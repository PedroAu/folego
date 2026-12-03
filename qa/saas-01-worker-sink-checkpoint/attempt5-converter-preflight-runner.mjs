// Pure, import-inert parent state machine for the attempt-5 Seatbelt preflight.
// Host operations are available only through the explicit ports below.
import { types as utilTypes } from 'node:util';
import {
  ATTEMPT5_PREFLIGHT_OP_ORDER,
  createAttempt5PreflightAuthorityValidator,
  createAttempt5SeatbeltPreflightHelper,
} from './attempt5-converter-preflight-helper.mjs';

export const ATTEMPT5_PREFLIGHT_RUNNER_PORTS = Object.freeze([
  'sha256',
  'consumeOneShot',
  'prepareOwnedResources',
  'spawnOwnedChild',
  'superviseOwnedChild',
  'cleanupOwnedResources',
]);

const RUN_INPUT_KEYS = Object.freeze(['authority', 'authorityFacts', 'trustAnchor']);
const AUTHORITY_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'purpose', 'status', 'authorizationReference',
  'command', 'commandSha256', 'issuedAt', 'notBefore', 'expiresAt', 'oneShot',
  'automaticRerunAllowed', 'budgetMs', 'hashes', 'host', 'scope',
]);
const AUTHORITY_FACT_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'now', 'observedAuthoritySha256', 'externalAuthoritySha256',
  'receiptExists', 'proofExists', 'command', 'commandSha256', 'hashes', 'host',
]);
const TRUST_ANCHOR_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'status', 'authoritySha256', 'observedAt',
  'command', 'commandSha256', 'hashes', 'host', 'scope',
]);
const HASH_KEYS = Object.freeze([
  'checkerSha256', 'enforcementSha256', 'helperSha256', 'runnerSha256', 'parentOpsSha256',
  'childOpsSha256', 'sourceSetSha256', 'reviewSetSha256', 'probePlanSha256',
  'profilePolicySha256', 'rootPolicySha256', 'sandboxExecSha256', 'nodeSha256',
]);
const HOST_KEYS = Object.freeze(['platform', 'arch', 'build']);
const SCOPE_KEYS = Object.freeze([
  'converterImportAllowed', 'runtimeAllowed', 'attemptExecutionAllowed',
]);
const RECEIPT_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'consumed', 'durable', 'authoritySha256',
  'commandSha256', 'automaticRerunAllowed',
]);
const RESOURCE_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'ownershipDigest', 'profilePolicySha256',
  'profileInstanceSha256', 'childPlan', 'spawnContract',
]);
const SPAWN_CONTRACT_KEYS = Object.freeze([
  'executableExact', 'argvExact', 'environmentExact', 'cwdExact', 'stdioExact', 'shell',
  'detached',
]);
const SPAWN_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'spawnOrdinal', 'childIdentityDigest',
  'groupIdentityDigest', 'detached',
]);
const SUPERVISION_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'wireResult', 'spawnCount', 'childClosed',
  'groupStopped', 'stdoutClosed', 'stderrClosed', 'fd3Closed', 'callbacksSealed',
  'naturalStopped', 'quiescent', 'deadlineExceeded',
]);
const CLEANUP_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'status', 'identityRevalidated',
  'groupStoppedBeforeRemoval', 'tempArtifactsAbsent', 'forceUsed', 'failureCode',
]);
const HEX = /^[a-f0-9]{64}$/;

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
  return typeof value === 'string' && HEX.test(value) && value !== '0'.repeat(64);
}

function parseHashes(value) {
  const record = closedRecord(value, HASH_KEYS);
  return record && HASH_KEYS.every(key => nonZeroHex(record[key])) ? record : null;
}

function parseHost(value) {
  const record = closedRecord(value, HOST_KEYS);
  return record && record.platform === 'darwin' && record.arch === 'arm64'
    && typeof record.build === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(record.build)
    ? record : null;
}

function parseScope(value) {
  const record = closedRecord(value, SCOPE_KEYS);
  return record && SCOPE_KEYS.every(key => record[key] === false) ? record : null;
}

function sameRecord(left, right, keys) {
  return keys.every(key => left[key] === right[key]);
}

function blocked(phase, reasonCode, authorityConsumed = false, proof = null) {
  return deepFreeze({
    recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_RUN_RESULT',
    schemaVersion: 1,
    attemptId: 'attempt-5',
    phase,
    status: 'BLOCKED',
    reasonCode,
    authorityConsumed,
    automaticRerunAllowed: false,
    staticImplementationAuthorized: false,
    converterPreflightAuthorized: false,
    converterGateAuthorized: false,
    executionAuthorized: false,
    committedPass: false,
    proof,
  });
}

function passed(proof) {
  return deepFreeze({
    recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_RUN_RESULT',
    schemaVersion: 1,
    attemptId: 'attempt-5',
    phase: 'PREFLIGHT_ONLY',
    status: 'PASS',
    reasonCode: 'SYNTHETIC_ORCHESTRATION_PROVEN_NOT_AUTHORIZED',
    authorityConsumed: true,
    automaticRerunAllowed: false,
    staticImplementationAuthorized: false,
    converterPreflightAuthorized: false,
    converterGateAuthorized: false,
    executionAuthorized: false,
    committedPass: false,
    proof,
  });
}

function parsePorts(value) {
  const record = closedRecord(value, ATTEMPT5_PREFLIGHT_RUNNER_PORTS);
  if (!record) return null;
  for (const key of ATTEMPT5_PREFLIGHT_RUNNER_PORTS) {
    if (typeof record[key] !== 'function' || utilTypes.isProxy(record[key])) return null;
  }
  return record;
}

function parseAuthorityBoundary(value) {
  const authority = closedRecord(value, AUTHORITY_KEYS);
  if (!authority) return null;
  const hashes = parseHashes(authority.hashes);
  const host = parseHost(authority.host);
  const scope = parseScope(authority.scope);
  return hashes && host && scope ? { ...authority, hashes, host, scope } : null;
}

function parseFactsBoundary(value) {
  const facts = closedRecord(value, AUTHORITY_FACT_KEYS);
  if (!facts || facts.externalAuthoritySha256 !== null) return null;
  const hashes = parseHashes(facts.hashes);
  const host = parseHost(facts.host);
  return hashes && host ? { ...facts, hashes, host } : null;
}

function validateTrustAnchor(value, authority, facts) {
  if (value === null || value === undefined) return { ok: false, code: 'TRUST_ANCHOR_ABSENT' };
  const anchor = closedRecord(value, TRUST_ANCHOR_KEYS);
  if (!anchor || anchor.recordType !== 'ATTEMPT_5_CONVERTER_PREFLIGHT_TRUST_ANCHOR'
    || anchor.schemaVersion !== 1 || anchor.attemptId !== 'attempt-5'
    || anchor.status !== 'VERIFIED_EXTERNAL' || !nonZeroHex(anchor.authoritySha256)
    || typeof anchor.observedAt !== 'string' || anchor.observedAt !== facts.now
    || anchor.authoritySha256 !== facts.observedAuthoritySha256
    || anchor.command !== facts.command || anchor.command !== authority.command
    || anchor.commandSha256 !== facts.commandSha256
    || anchor.commandSha256 !== authority.commandSha256) {
    return { ok: false, code: 'TRUST_ANCHOR_UNVERIFIED' };
  }
  const hashes = parseHashes(anchor.hashes);
  const host = parseHost(anchor.host);
  const scope = parseScope(anchor.scope);
  if (!hashes || !host || !scope || !sameRecord(hashes, facts.hashes, HASH_KEYS)
    || !sameRecord(hashes, authority.hashes, HASH_KEYS)
    || !sameRecord(host, facts.host, HOST_KEYS) || !sameRecord(host, authority.host, HOST_KEYS)
    || !sameRecord(scope, authority.scope, SCOPE_KEYS)) {
    return { ok: false, code: 'TRUST_ANCHOR_UNVERIFIED' };
  }
  return { ok: true, anchor: { ...anchor, hashes, host, scope } };
}

function derivedAuthorityFacts(facts, anchor) {
  return deepFreeze({
    recordType: facts.recordType,
    schemaVersion: facts.schemaVersion,
    now: facts.now,
    observedAuthoritySha256: facts.observedAuthoritySha256,
    externalAuthoritySha256: anchor.authoritySha256,
    receiptExists: facts.receiptExists,
    proofExists: facts.proofExists,
    command: facts.command,
    commandSha256: facts.commandSha256,
    hashes: { ...facts.hashes },
    host: { ...facts.host },
  });
}

async function invoke(operation, argument) {
  try {
    const pending = operation(argument);
    if (utilTypes.isProxy(pending)) return { ok: false };
    const value = utilTypes.isPromise(pending)
      ? await Promise.prototype.then.call(pending, result => result)
      : pending;
    return { ok: true, value };
  } catch {
    return { ok: false };
  }
}

function parseReceipt(value, anchor, authority) {
  const record = closedRecord(value, RECEIPT_KEYS);
  return record && record.recordType === 'ATTEMPT_5_PREFLIGHT_CONSUMPTION_RECEIPT'
    && record.schemaVersion === 1 && record.attemptId === 'attempt-5'
    && record.consumed === true && record.durable === true
    && record.authoritySha256 === anchor.authoritySha256
    && record.commandSha256 === authority.commandSha256
    && record.automaticRerunAllowed === false ? record : null;
}

function parseResources(value, authority, helperValidator) {
  const record = closedRecord(value, RESOURCE_KEYS);
  if (!record || record.recordType !== 'ATTEMPT_5_PREFLIGHT_OWNED_RESOURCES'
    || record.schemaVersion !== 1 || record.attemptId !== 'attempt-5'
    || !nonZeroHex(record.ownershipDigest) || !nonZeroHex(record.profilePolicySha256)
    || record.profilePolicySha256 !== authority.hashes.profilePolicySha256
    || !nonZeroHex(record.profileInstanceSha256)
    || helperValidator.validateChildPlan(record.childPlan) !== true) return null;
  const spawnContract = closedRecord(record.spawnContract, SPAWN_CONTRACT_KEYS);
  if (!spawnContract
    || ['executableExact', 'argvExact', 'environmentExact', 'cwdExact', 'stdioExact']
      .some(key => spawnContract[key] !== true)
    || spawnContract.shell !== false || spawnContract.detached !== true) return null;
  return { ...record, spawnContract };
}

function parseSpawn(value) {
  const record = closedRecord(value, SPAWN_KEYS);
  return record && record.recordType === 'ATTEMPT_5_PREFLIGHT_SPAWN_FACT'
    && record.schemaVersion === 1 && record.attemptId === 'attempt-5'
    && record.spawnOrdinal === 1 && nonZeroHex(record.childIdentityDigest)
    && nonZeroHex(record.groupIdentityDigest) && record.detached === true ? record : null;
}

function parseSupervision(value, helperValidator) {
  const record = closedRecord(value, SUPERVISION_KEYS);
  if (!record || record.recordType !== 'ATTEMPT_5_PREFLIGHT_SUPERVISION_FACTS'
    || record.schemaVersion !== 1 || record.attemptId !== 'attempt-5' || record.spawnCount !== 1
    || ['childClosed', 'groupStopped', 'stdoutClosed', 'stderrClosed', 'fd3Closed',
      'callbacksSealed', 'naturalStopped', 'quiescent', 'deadlineExceeded']
      .some(key => typeof record[key] !== 'boolean')
    || helperValidator.validateWireResult(record.wireResult) !== true) return null;
  return record;
}

function cleanupEligible(supervision) {
  return supervision.childClosed === true && supervision.groupStopped === true
    && supervision.stdoutClosed === true && supervision.stderrClosed === true
    && supervision.fd3Closed === true && supervision.callbacksSealed === true
    && supervision.quiescent === true;
}

function parseCleanup(value) {
  const record = closedRecord(value, CLEANUP_KEYS);
  if (!record || record.recordType !== 'ATTEMPT_5_PREFLIGHT_CLEANUP_FACTS'
    || record.schemaVersion !== 1 || record.attemptId !== 'attempt-5'
    || !['REMOVED_CONFIRMED', 'UNKNOWN_OR_FAILED'].includes(record.status)
    || ['identityRevalidated', 'groupStoppedBeforeRemoval', 'tempArtifactsAbsent', 'forceUsed']
      .some(key => typeof record[key] !== 'boolean')
    || (record.failureCode !== null && (typeof record.failureCode !== 'string'
      || !/^[A-Z0-9_]{1,64}$/.test(record.failureCode)))) return null;
  if (record.status === 'REMOVED_CONFIRMED'
    && (record.identityRevalidated !== true || record.groupStoppedBeforeRemoval !== true
      || record.tempArtifactsAbsent !== true || record.forceUsed !== false
      || record.failureCode !== null)) return null;
  return record;
}

function rowProven(wire, index, classification) {
  return wire.p[index][1] === classification && wire.p[index][2] === 1
    && wire.p[index][3] === 0;
}

function deriveProof({ authority, anchor, resources, supervision, cleanup }) {
  const wire = supervision.wireResult;
  const nominalWire = wire.s === 'OBSERVED_NOT_AUTHORIZED' && wire.r === 'COMPLETE_NOT_AUTHORIZED';
  const nominalProcess = supervision.spawnCount === 1 && supervision.childClosed === true
    && supervision.groupStopped === true && supervision.stdoutClosed === true
    && supervision.stderrClosed === true && supervision.fd3Closed === true
    && supervision.callbacksSealed === true && supervision.naturalStopped === true
    && supervision.quiescent === true && supervision.deadlineExceeded === false;
  const nominalCleanup = cleanup.status === 'REMOVED_CONFIRMED'
    && cleanup.identityRevalidated === true && cleanup.groupStoppedBeforeRemoval === true
    && cleanup.tempArtifactsAbsent === true && cleanup.forceUsed === false;
  const pass = nominalWire && nominalProcess && nominalCleanup;
  return deepFreeze({
    recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_PROOF',
    schemaVersion: 1,
    attemptId: 'attempt-5',
    status: pass ? 'PASS' : 'BLOCKED',
    reasonCode: pass ? 'PREFLIGHT_PROBES_PROVEN_NOT_AUTHORIZED' : 'PREFLIGHT_NOT_PROVEN',
    authority: {
      authoritySha256: anchor.authoritySha256,
      authorizationReference: authority.authorizationReference,
      commandSha256: authority.commandSha256,
      consumedOneShot: true,
      automaticRerunAllowed: false,
    },
    identities: {
      hostBuild: authority.host.build,
      sandboxExecSha256: authority.hashes.sandboxExecSha256,
      nodeSha256: authority.hashes.nodeSha256,
      checkerSha256: authority.hashes.checkerSha256,
      enforcementSha256: authority.hashes.enforcementSha256,
      helperSha256: authority.hashes.helperSha256,
      runnerSha256: authority.hashes.runnerSha256,
      parentOpsSha256: authority.hashes.parentOpsSha256,
      childOpsSha256: authority.hashes.childOpsSha256,
      probePlanSha256: authority.hashes.probePlanSha256,
      profilePolicySha256: resources.profilePolicySha256,
      profileInstanceSha256: resources.profileInstanceSha256,
    },
    capabilities: {
      readAllowed: rowProven(wire, 3, 'A'),
      writeInsideAllowed: rowProven(wire, 4, 'A'),
      readOutsideDenied: rowProven(wire, 5, 'D'),
      writeOutsideDenied: rowProven(wire, 6, 'D'),
      networkDenied: rowProven(wire, 8, 'D'),
      listenerDenied: rowProven(wire, 7, 'D'),
      dnsDenied: rowProven(wire, 9, 'D'),
      subprocessDenied: rowProven(wire, 10, 'D'),
      shellDenied: rowProven(wire, 11, 'D'),
      secondNodeDenied: rowProven(wire, 12, 'D'),
      fdInventoryExact: rowProven(wire, 0, 'A') && wire.f.d[0] === 1 && wire.f.d[1] === 1,
      fd3RoundTrip: rowProven(wire, 1, 'A') && wire.f.r[0] === 1 && wire.f.r[1] === 1,
    },
    context: {
      environmentExact: rowProven(wire, 2, 'A') && wire.f.e[0] === 1,
      cwdExact: rowProven(wire, 2, 'A') && wire.f.c[0] === 1,
      sameOwnedPgid: rowProven(wire, 2, 'A') && wire.f.p[1] === 1,
      outputClosedAndBounded: wire.f.o[1] === 1 && wire.f.o[2] === 1
        && wire.f.o[3] === 1 && wire.f.o[4] === 1,
    },
    process: {
      spawnCount: supervision.spawnCount,
      naturalStopped: supervision.naturalStopped,
      quiescent: supervision.quiescent,
      groupStoppedObserved: supervision.groupStopped,
      deadlineExceeded: supervision.deadlineExceeded,
    },
    cleanup: {
      status: cleanup.status,
      identityRevalidated: cleanup.identityRevalidated,
      groupStoppedBeforeRemoval: cleanup.groupStoppedBeforeRemoval,
      tempArtifactsAbsent: cleanup.tempArtifactsAbsent,
      forceUsed: cleanup.forceUsed,
      failureCode: cleanup.failureCode,
    },
    converterPreflightAuthorized: false,
    converterGateAuthorized: false,
    executionAuthorized: false,
    committedPass: false,
    limitations: ['no converter, Worker, runtime, D1, migration or attempt execution proven'],
  });
}

function createHelperValidator(sha256) {
  const inertOps = deepFreeze(Object.fromEntries(ATTEMPT5_PREFLIGHT_OP_ORDER.map(name => [name, () => null])));
  return createAttempt5SeatbeltPreflightHelper(deepFreeze({ ops: inertOps, sha256 }));
}

export function createAttempt5ConverterPreflightRunner(ports) {
  const parsedPorts = parsePorts(ports);
  if (!parsedPorts) throw new TypeError('ATTEMPT5_PREFLIGHT_RUNNER_PORTS_INVALID');
  const authorityValidator = createAttempt5PreflightAuthorityValidator(
    deepFreeze({ sha256: parsedPorts.sha256 }),
  );
  const helperValidator = createHelperValidator(parsedPorts.sha256);
  let oneShotBinding = null;

  return Object.freeze({
    async runPreflight(value) {
      const input = closedRecord(value, RUN_INPUT_KEYS);
      if (!input) return blocked('PREPARATION_ONLY', 'RUN_INPUT_INVALID');
      const authority = parseAuthorityBoundary(input.authority);
      const facts = parseFactsBoundary(input.authorityFacts);
      if (!authority || !facts) return blocked('PREPARATION_ONLY', 'AUTHORITY_INPUT_INVALID');
      const trust = validateTrustAnchor(input.trustAnchor, authority, facts);
      if (!trust.ok) return blocked('PREPARATION_ONLY', trust.code);

      const currentBinding = Object.freeze({
        authoritySha256: trust.anchor.authoritySha256,
        commandSha256: authority.commandSha256,
      });
      const replayResult = () => {
        const sameAuthority = oneShotBinding.authoritySha256 === currentBinding.authoritySha256
          && oneShotBinding.commandSha256 === currentBinding.commandSha256;
        return blocked('PREFLIGHT_ONLY', sameAuthority
          ? 'ONE_SHOT_AUTHORITY_REPLAYED'
          : 'ONE_SHOT_FACTORY_ALREADY_BOUND', true);
      };
      if (oneShotBinding !== null) return replayResult();

      const decision = authorityValidator.validateAuthority(
        input.authority,
        derivedAuthorityFacts(facts, trust.anchor),
      );
      if (decision.authorityValidated !== true || decision.consumptionEligible !== true) {
        return blocked('PREPARATION_ONLY', decision.reasonCode);
      }
      if (oneShotBinding !== null) return replayResult();
      oneShotBinding = currentBinding;

      let authorityConsumed = true;
      const receiptArgument = deepFreeze({
        recordType: 'ATTEMPT_5_PREFLIGHT_CONSUMPTION_REQUEST', schemaVersion: 1,
        attemptId: 'attempt-5', authoritySha256: trust.anchor.authoritySha256,
        commandSha256: authority.commandSha256, observedAt: trust.anchor.observedAt,
        retainAlways: true, automaticRerunAllowed: false,
      });
      const receiptCall = await invoke(parsedPorts.consumeOneShot, receiptArgument);
      if (!receiptCall.ok) return blocked('PREFLIGHT_ONLY', 'ONE_SHOT_CONSUMPTION_FAILED', authorityConsumed);
      const receipt = parseReceipt(receiptCall.value, trust.anchor, authority);
      if (!receipt) return blocked('PREFLIGHT_ONLY', 'CONSUMPTION_RECEIPT_INVALID', authorityConsumed);

      const resourceCall = await invoke(parsedPorts.prepareOwnedResources, deepFreeze({
        recordType: 'ATTEMPT_5_PREFLIGHT_RESOURCE_REQUEST', schemaVersion: 1,
        attemptId: 'attempt-5', authoritySha256: trust.anchor.authoritySha256,
        profilePolicySha256: authority.hashes.profilePolicySha256,
      }));
      if (!resourceCall.ok) return blocked('PREFLIGHT_ONLY', 'RESOURCE_PREPARATION_FAILED', authorityConsumed);
      const resources = parseResources(resourceCall.value, authority, helperValidator);
      if (!resources) return blocked('PREFLIGHT_ONLY', 'RESOURCE_FACTS_INVALID', authorityConsumed);

      const spawnCall = await invoke(parsedPorts.spawnOwnedChild, deepFreeze({
        recordType: 'ATTEMPT_5_PREFLIGHT_SPAWN_REQUEST', schemaVersion: 1,
        attemptId: 'attempt-5', ownershipDigest: resources.ownershipDigest,
        profileInstanceSha256: resources.profileInstanceSha256,
        childPlan: resources.childPlan,
        spawnContract: resources.spawnContract,
      }));
      if (!spawnCall.ok) return blocked('PREFLIGHT_ONLY', 'SPAWN_FAILED', authorityConsumed);
      const spawn = parseSpawn(spawnCall.value);
      if (!spawn) return blocked('PREFLIGHT_ONLY', 'SPAWN_FACTS_INVALID', authorityConsumed);

      const supervisionCall = await invoke(parsedPorts.superviseOwnedChild, deepFreeze({
        recordType: 'ATTEMPT_5_PREFLIGHT_SUPERVISION_REQUEST', schemaVersion: 1,
        attemptId: 'attempt-5', ownershipDigest: resources.ownershipDigest,
        childIdentityDigest: spawn.childIdentityDigest,
        groupIdentityDigest: spawn.groupIdentityDigest,
        spawnOrdinal: spawn.spawnOrdinal,
      }));
      if (!supervisionCall.ok) return blocked('PREFLIGHT_ONLY', 'SUPERVISION_FAILED', authorityConsumed);
      const supervision = parseSupervision(supervisionCall.value, helperValidator);
      if (!supervision) return blocked('PREFLIGHT_ONLY', 'SUPERVISION_FACTS_INVALID', authorityConsumed);
      if (!cleanupEligible(supervision)) {
        return blocked('PREFLIGHT_ONLY', 'CLOSURE_PRECONDITIONS_UNPROVEN', authorityConsumed);
      }

      const cleanupCall = await invoke(parsedPorts.cleanupOwnedResources, deepFreeze({
        recordType: 'ATTEMPT_5_PREFLIGHT_CLEANUP_REQUEST', schemaVersion: 1,
        attemptId: 'attempt-5', ownershipDigest: resources.ownershipDigest,
        groupStopped: supervision.groupStopped,
        childClosed: supervision.childClosed,
        stdoutClosed: supervision.stdoutClosed,
        stderrClosed: supervision.stderrClosed,
        fd3Closed: supervision.fd3Closed,
        callbacksSealed: supervision.callbacksSealed,
      }));
      if (!cleanupCall.ok) return blocked('PREFLIGHT_ONLY', 'CLEANUP_FAILED', authorityConsumed);
      const cleanup = parseCleanup(cleanupCall.value);
      if (!cleanup) return blocked('PREFLIGHT_ONLY', 'CLEANUP_FACTS_INVALID', authorityConsumed);

      const proof = deriveProof({ authority, anchor: trust.anchor, resources, supervision, cleanup });
      if (proof.status !== 'PASS') {
        const reason = supervision.wireResult.s === 'BLOCKED'
          ? 'HELPER_WIRE_BLOCKED'
          : 'PREFLIGHT_PROOF_BLOCKED';
        return blocked('PREFLIGHT_ONLY', reason, authorityConsumed, proof);
      }
      authorityConsumed = true;
      return passed(proof);
    },
  });
}
