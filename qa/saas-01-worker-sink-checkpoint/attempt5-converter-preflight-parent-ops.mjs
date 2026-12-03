// Static parent host-ops contract. All effects are supplied by six specific
// synthetic capabilities; this module has no operational imports or defaults.
import { types as utilTypes } from 'node:util';
import {
  ATTEMPT5_PREFLIGHT_OP_ORDER,
  createAttempt5SeatbeltPreflightHelper,
} from './attempt5-converter-preflight-helper.mjs';

export const ATTEMPT5_PREFLIGHT_PARENT_CAPABILITIES = Object.freeze([
  'hashAuthorizedString',
  'persistExclusiveReceipt',
  'materializeOwnedResources',
  'spawnLiteralChild',
  'superviseOwnedChild',
  'revalidateAndCleanupOwnedResources',
]);

export const ATTEMPT5_PREFLIGHT_PARENT_PORTS = Object.freeze([
  'sha256', 'consumeOneShot', 'prepareOwnedResources', 'spawnOwnedChild',
  'superviseOwnedChild', 'cleanupOwnedResources',
]);

export const ATTEMPT5_PREFLIGHT_LITERAL_SPAWN_MODEL = deepFreeze({
  executable: '/usr/bin/sandbox-exec',
  argvRoles: ['-f', 'PROFILE_PATH', 'NODE_REALPATH', 'HELPER_REALPATH',
    '--owned-seatbelt-preflight-child', 'CANONICAL_ROOT'],
  environmentKeys: ['TMPDIR', 'TMP', 'TEMP', 'WRANGLER_SEND_METRICS',
    'CLOUDFLARE_CF_FETCH_ENABLED'],
  environmentConstants: { WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false' },
  cwdRole: 'CANONICAL_ROOT',
  stdio: ['ignore', 'pipe', 'pipe', 'duplex'],
  fd4PlusInherited: false,
  shell: false,
  detached: true,
});

const HEX = /^[a-f0-9]{64}$/;
const CONSUME_REQUEST_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'authoritySha256', 'commandSha256',
  'observedAt', 'retainAlways', 'automaticRerunAllowed',
]);
const PERSISTENCE_KEYS = Object.freeze([
  'status', 'openedExclusive', 'written', 'fsyncedFile', 'closed', 'fsyncedDirectory',
  'receiptPreexisted', 'durabilityAmbiguous', 'authoritySha256', 'commandSha256',
]);
const RESOURCE_REQUEST_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'authoritySha256', 'profilePolicySha256',
]);
const RESOURCE_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'ownershipDigest', 'profilePolicySha256',
  'profileInstanceSha256', 'childPlan', 'spawnContract',
]);
const SPAWN_CONTRACT_KEYS = Object.freeze([
  'executableExact', 'argvExact', 'environmentExact', 'cwdExact', 'stdioExact', 'shell',
  'detached',
]);
const SPAWN_REQUEST_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'ownershipDigest', 'profileInstanceSha256',
  'childPlan', 'spawnContract',
]);
const SPAWN_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'spawnOrdinal', 'childIdentityDigest',
  'groupIdentityDigest', 'detached',
]);
const SUPERVISION_REQUEST_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'ownershipDigest', 'childIdentityDigest',
  'groupIdentityDigest', 'spawnOrdinal',
]);
const SUPERVISION_WRAPPER_KEYS = Object.freeze(['supervision', 'transport', 'lifecycle']);
const SUPERVISION_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'wireResult', 'spawnCount', 'childClosed',
  'groupStopped', 'stdoutClosed', 'stderrClosed', 'fd3Closed', 'callbacksSealed',
  'naturalStopped', 'quiescent', 'deadlineExceeded',
]);
const TRANSPORT_KEYS = Object.freeze([
  'stdoutBytes', 'stdoutChunks', 'stdoutUtf8', 'singleJsonLine', 'duplicateKeys',
  'bytesAfterNewline', 'stderrBytes', 'fd3Bounded', 'drainedAfterOverflow', 'lateBytes',
  'stdoutEnd', 'stdoutClose', 'stderrEnd', 'stderrClose', 'fd3Close',
]);
const LIFECYCLE_KEYS = Object.freeze([
  'totalMs', 'childMs', 'finalizationMs', 'handshakeMs', 'termGraceMs', 'absoluteCutoffs',
  'deadlineRenewed', 'termRequested', 'termSent', 'killRequested', 'killSent',
  'childClosed', 'groupStoppedObserved', 'stableAbsenceObserved', 'callbacksSealed',
  'lateCallbackRejected', 'quiescent',
]);
const CLEANUP_REQUEST_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'ownershipDigest', 'groupStopped',
  'childClosed', 'stdoutClosed', 'stderrClosed', 'fd3Closed', 'callbacksSealed',
]);
const CLEANUP_WRAPPER_KEYS = Object.freeze(['cleanup', 'revalidation']);
const CLEANUP_KEYS = Object.freeze([
  'recordType', 'schemaVersion', 'attemptId', 'status', 'identityRevalidated',
  'groupStoppedBeforeRemoval', 'tempArtifactsAbsent', 'forceUsed', 'failureCode',
]);
const REVALIDATION_KEYS = Object.freeze([
  'ancestryStable', 'realpathStable', 'ownerStable', 'modeStable', 'devInoStable',
  'typeStable', 'symlinkAbsent', 'hardlinkAbsent', 'descendantsExact', 'canariesExact',
  'insideWriteAbsent', 'groupStopped', 'removed', 'forceUsed',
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
  return typeof value === 'string' && HEX.test(value) && value !== '0'.repeat(64);
}

function parseCapabilities(value) {
  const record = closedRecord(value, ATTEMPT5_PREFLIGHT_PARENT_CAPABILITIES);
  if (!record) return null;
  return ATTEMPT5_PREFLIGHT_PARENT_CAPABILITIES.every(key => typeof record[key] === 'function'
    && !utilTypes.isProxy(record[key])) ? record : null;
}

async function invoke(operation, input) {
  try {
    const pending = operation(input);
    if (utilTypes.isProxy(pending)) return { ok: false };
    if (utilTypes.isPromise(pending)) {
      return { ok: true, value: await Promise.prototype.then.call(pending, value => value) };
    }
    if (pending && typeof pending === 'object') return { ok: true, value: pending };
    return { ok: true, value: pending };
  } catch {
    return { ok: false };
  }
}

function matches(left, right, keys) {
  return keys.every(key => left[key] === right[key]);
}

function parseResources(value, request, helper) {
  const record = closedRecord(value, RESOURCE_KEYS);
  if (!record || record.recordType !== 'ATTEMPT_5_PREFLIGHT_OWNED_RESOURCES'
    || record.schemaVersion !== 1 || record.attemptId !== 'attempt-5'
    || !nonZeroHex(record.ownershipDigest) || !nonZeroHex(record.profilePolicySha256)
    || record.profilePolicySha256 !== request.profilePolicySha256
    || !nonZeroHex(record.profileInstanceSha256)
    || record.profileInstanceSha256 === record.profilePolicySha256
    || helper.validateChildPlan(record.childPlan) !== true) return null;
  const contract = closedRecord(record.spawnContract, SPAWN_CONTRACT_KEYS);
  if (!contract || ['executableExact', 'argvExact', 'environmentExact', 'cwdExact', 'stdioExact']
    .some(key => contract[key] !== true) || contract.shell !== false || contract.detached !== true) return null;
  return { ...record, spawnContract: contract };
}

function parseSpawn(value) {
  const record = closedRecord(value, SPAWN_KEYS);
  return record && record.recordType === 'ATTEMPT_5_PREFLIGHT_SPAWN_FACT'
    && record.schemaVersion === 1 && record.attemptId === 'attempt-5'
    && record.spawnOrdinal === 1 && nonZeroHex(record.childIdentityDigest)
    && nonZeroHex(record.groupIdentityDigest) && record.detached === true ? record : null;
}

function parseSupervision(value, helper) {
  const wrapper = closedRecord(value, SUPERVISION_WRAPPER_KEYS);
  if (!wrapper) return null;
  const supervision = closedRecord(wrapper.supervision, SUPERVISION_KEYS);
  const transport = closedRecord(wrapper.transport, TRANSPORT_KEYS);
  const lifecycle = closedRecord(wrapper.lifecycle, LIFECYCLE_KEYS);
  if (!supervision || !transport || !lifecycle
    || supervision.recordType !== 'ATTEMPT_5_PREFLIGHT_SUPERVISION_FACTS'
    || supervision.schemaVersion !== 1 || supervision.attemptId !== 'attempt-5'
    || supervision.spawnCount !== 1 || helper.validateWireResult(supervision.wireResult) !== true
    || ['childClosed', 'groupStopped', 'stdoutClosed', 'stderrClosed', 'fd3Closed',
      'callbacksSealed', 'naturalStopped', 'quiescent', 'deadlineExceeded']
      .some(key => typeof supervision[key] !== 'boolean')) return null;
  const transportValid = Number.isSafeInteger(transport.stdoutBytes) && transport.stdoutBytes > 0
    && transport.stdoutBytes <= 1024 && Number.isSafeInteger(transport.stdoutChunks)
    && transport.stdoutChunks > 0 && transport.stdoutChunks <= 8 && transport.stdoutUtf8 === true
    && transport.stdoutBytes === supervision.wireResult.f.o[0]
    && transport.stdoutChunks === supervision.wireResult.f.o[1]
    && transport.singleJsonLine === true && transport.duplicateKeys === false
    && transport.bytesAfterNewline === false && Number.isSafeInteger(transport.stderrBytes)
    && transport.stderrBytes === 0
    && transport.fd3Bounded === true && transport.drainedAfterOverflow === true
    && transport.lateBytes === false && transport.stdoutEnd === true
    && transport.stdoutClose === true && transport.stderrEnd === true
    && transport.stderrClose === true && transport.fd3Close === true;
  const lifecycleValid = lifecycle.totalMs === 20_000 && lifecycle.childMs === 17_000
    && lifecycle.finalizationMs === 3_000 && lifecycle.handshakeMs <= 5_000
    && lifecycle.handshakeMs > 0 && lifecycle.termGraceMs === 500
    && lifecycle.absoluteCutoffs === true && lifecycle.deadlineRenewed === false
    && ['termRequested', 'termSent', 'killRequested', 'killSent', 'childClosed',
      'groupStoppedObserved', 'stableAbsenceObserved', 'callbacksSealed',
      'lateCallbackRejected', 'quiescent'].every(key => typeof lifecycle[key] === 'boolean')
    && lifecycle.childClosed === supervision.childClosed
    && lifecycle.groupStoppedObserved === supervision.groupStopped
    && lifecycle.stableAbsenceObserved === supervision.groupStopped
    && lifecycle.callbacksSealed === supervision.callbacksSealed
    && lifecycle.lateCallbackRejected === true && lifecycle.quiescent === supervision.quiescent;
  return transportValid && lifecycleValid ? { supervision, transport, lifecycle } : null;
}

function parseCleanup(value) {
  const wrapper = closedRecord(value, CLEANUP_WRAPPER_KEYS);
  if (!wrapper) return null;
  const cleanup = closedRecord(wrapper.cleanup, CLEANUP_KEYS);
  const revalidation = closedRecord(wrapper.revalidation, REVALIDATION_KEYS);
  if (!cleanup || !revalidation || cleanup.recordType !== 'ATTEMPT_5_PREFLIGHT_CLEANUP_FACTS'
    || cleanup.schemaVersion !== 1 || cleanup.attemptId !== 'attempt-5'
    || !['REMOVED_CONFIRMED', 'UNKNOWN_OR_FAILED'].includes(cleanup.status)
    || ['identityRevalidated', 'groupStoppedBeforeRemoval', 'tempArtifactsAbsent', 'forceUsed']
      .some(key => typeof cleanup[key] !== 'boolean')
    || (cleanup.failureCode !== null && (typeof cleanup.failureCode !== 'string'
      || !/^[A-Z0-9_]{1,64}$/.test(cleanup.failureCode)))
    || REVALIDATION_KEYS.some(key => typeof revalidation[key] !== 'boolean')) return null;
  return { cleanup, revalidation };
}

function unknownCleanup(code) {
  return deepFreeze({
    recordType: 'ATTEMPT_5_PREFLIGHT_CLEANUP_FACTS', schemaVersion: 1,
    attemptId: 'attempt-5', status: 'UNKNOWN_OR_FAILED', identityRevalidated: false,
    groupStoppedBeforeRemoval: false, tempArtifactsAbsent: false, forceUsed: false,
    failureCode: code,
  });
}

function createHelperValidator(sha256) {
  const ops = deepFreeze(Object.fromEntries(ATTEMPT5_PREFLIGHT_OP_ORDER.map(name => [name, () => null])));
  return createAttempt5SeatbeltPreflightHelper(deepFreeze({ ops, sha256 }));
}

export function createAttempt5ConverterPreflightParentOps(configuration) {
  const wrapper = closedRecord(configuration, ['capabilities']);
  const capabilities = wrapper ? parseCapabilities(wrapper.capabilities) : null;
  if (!capabilities) throw new TypeError('ATTEMPT5_PREFLIGHT_PARENT_CAPABILITIES_INVALID');

  const sha256 = value => {
    if (typeof value !== 'string') throw new TypeError('PREFLIGHT_HASH_INPUT_INVALID');
    let result;
    try {
      result = capabilities.hashAuthorizedString(value);
    } catch {
      throw new Error('PREFLIGHT_HASH_FAILED');
    }
    if (utilTypes.isProxy(result) || utilTypes.isPromise(result) || !nonZeroHex(result)) {
      throw new Error('PREFLIGHT_HASH_FAILED');
    }
    return result;
  };
  const helper = createHelperValidator(sha256);
  const ledger = {
    consumptionBound: false, authoritySha256: null, commandSha256: null, durable: false,
    resourceAttempted: false, resources: null, spawnAttempted: false, spawn: null,
    supervisionAttempted: false, supervision: null, cleanupTerminal: false,
  };

  const ports = {
    sha256,
    async consumeOneShot(value) {
      const request = closedRecord(value, CONSUME_REQUEST_KEYS);
      if (!request || request.recordType !== 'ATTEMPT_5_PREFLIGHT_CONSUMPTION_REQUEST'
        || request.schemaVersion !== 1 || request.attemptId !== 'attempt-5'
        || !nonZeroHex(request.authoritySha256) || !nonZeroHex(request.commandSha256)
        || typeof request.observedAt !== 'string' || request.retainAlways !== true
        || request.automaticRerunAllowed !== false) throw new Error('PREFLIGHT_CONSUME_REQUEST_INVALID');
      if (ledger.consumptionBound) throw new Error('PREFLIGHT_ONE_SHOT_REPLAYED');
      ledger.consumptionBound = true;
      ledger.authoritySha256 = request.authoritySha256;
      ledger.commandSha256 = request.commandSha256;
      const persisted = await invoke(capabilities.persistExclusiveReceipt, deepFreeze({
        recordType: 'ATTEMPT_5_PREFLIGHT_RECEIPT_PERSIST_REQUEST', schemaVersion: 1,
        attemptId: 'attempt-5', authoritySha256: request.authoritySha256,
        commandSha256: request.commandSha256, observedAt: request.observedAt,
        flags: 'O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW', mode: 0o600,
        writeCanonical: true, fsyncFile: true, closeObserved: true, fsyncDirectory: true,
        retainAlways: true, automaticRerunAllowed: false,
      }));
      const facts = persisted.ok ? closedRecord(persisted.value, PERSISTENCE_KEYS) : null;
      if (!facts || facts.status !== 'DURABLE' || facts.openedExclusive !== true
        || facts.written !== true || facts.fsyncedFile !== true || facts.closed !== true
        || facts.fsyncedDirectory !== true || facts.receiptPreexisted !== false
        || facts.durabilityAmbiguous !== false || facts.authoritySha256 !== request.authoritySha256
        || facts.commandSha256 !== request.commandSha256) {
        throw new Error('PREFLIGHT_ONE_SHOT_DURABILITY_UNKNOWN');
      }
      ledger.durable = true;
      return deepFreeze({
        recordType: 'ATTEMPT_5_PREFLIGHT_CONSUMPTION_RECEIPT', schemaVersion: 1,
        attemptId: 'attempt-5', consumed: true, durable: true,
        authoritySha256: request.authoritySha256, commandSha256: request.commandSha256,
        automaticRerunAllowed: false,
      });
    },
    async prepareOwnedResources(value) {
      const request = closedRecord(value, RESOURCE_REQUEST_KEYS);
      if (!request || !ledger.durable || ledger.resourceAttempted
        || request.recordType !== 'ATTEMPT_5_PREFLIGHT_RESOURCE_REQUEST'
        || request.schemaVersion !== 1 || request.attemptId !== 'attempt-5'
        || request.authoritySha256 !== ledger.authoritySha256
        || !nonZeroHex(request.profilePolicySha256)) throw new Error('PREFLIGHT_RESOURCE_REQUEST_INVALID');
      ledger.resourceAttempted = true;
      const materialized = await invoke(capabilities.materializeOwnedResources, deepFreeze({
        ...request, rootMode: 0o700, canaryMode: 0o600, profileMode: 0o600,
        siblingsExact: true, policyAndInstanceDigestsDistinct: true,
        spawnModel: ATTEMPT5_PREFLIGHT_LITERAL_SPAWN_MODEL,
      }));
      const resources = materialized.ok ? parseResources(materialized.value, request, helper) : null;
      if (!resources) throw new Error('PREFLIGHT_RESOURCE_FACTS_INVALID');
      ledger.resources = resources;
      return materialized.value;
    },
    async spawnOwnedChild(value) {
      const request = closedRecord(value, SPAWN_REQUEST_KEYS);
      const requestContract = request ? closedRecord(request.spawnContract, SPAWN_CONTRACT_KEYS) : null;
      if (!request || !ledger.resources || ledger.spawnAttempted
        || request.recordType !== 'ATTEMPT_5_PREFLIGHT_SPAWN_REQUEST'
        || request.schemaVersion !== 1 || request.attemptId !== 'attempt-5'
        || request.ownershipDigest !== ledger.resources.ownershipDigest
        || request.profileInstanceSha256 !== ledger.resources.profileInstanceSha256
        || request.childPlan !== ledger.resources.childPlan || !requestContract
        || !matches(requestContract, ledger.resources.spawnContract, SPAWN_CONTRACT_KEYS)) {
        throw new Error('PREFLIGHT_SPAWN_REQUEST_INVALID');
      }
      ledger.spawnAttempted = true;
      const spawned = await invoke(capabilities.spawnLiteralChild, deepFreeze({
        recordType: 'ATTEMPT_5_PREFLIGHT_LITERAL_SPAWN_REQUEST', schemaVersion: 1,
        attemptId: 'attempt-5', ownershipDigest: ledger.resources.ownershipDigest,
        profileInstanceSha256: ledger.resources.profileInstanceSha256,
        childPlan: ledger.resources.childPlan, spawnModel: ATTEMPT5_PREFLIGHT_LITERAL_SPAWN_MODEL,
      }));
      const facts = spawned.ok ? parseSpawn(spawned.value) : null;
      if (!facts) throw new Error('PREFLIGHT_SPAWN_FAILED');
      ledger.spawn = facts;
      return spawned.value;
    },
    async superviseOwnedChild(value) {
      const request = closedRecord(value, SUPERVISION_REQUEST_KEYS);
      if (!request || !ledger.spawn || ledger.supervisionAttempted
        || request.recordType !== 'ATTEMPT_5_PREFLIGHT_SUPERVISION_REQUEST'
        || request.schemaVersion !== 1 || request.attemptId !== 'attempt-5'
        || request.ownershipDigest !== ledger.resources.ownershipDigest
        || request.childIdentityDigest !== ledger.spawn.childIdentityDigest
        || request.groupIdentityDigest !== ledger.spawn.groupIdentityDigest
        || request.spawnOrdinal !== 1) throw new Error('PREFLIGHT_SUPERVISION_REQUEST_INVALID');
      ledger.supervisionAttempted = true;
      const supervised = await invoke(capabilities.superviseOwnedChild, deepFreeze({
        ...request, outputBytesCap: 1024, outputChunksCap: 8, stderrBytesCap: 0,
        totalMs: 20_000, childMs: 17_000, finalizationMs: 3_000,
        handshakeMs: 5_000, termGraceMs: 500, absoluteCutoffs: true,
      }));
      const facts = supervised.ok ? parseSupervision(supervised.value, helper) : null;
      if (!facts) throw new Error('PREFLIGHT_SUPERVISION_FACTS_INVALID');
      ledger.supervision = facts;
      return facts.supervision;
    },
    async cleanupOwnedResources(value) {
      const request = closedRecord(value, CLEANUP_REQUEST_KEYS);
      const supervision = ledger.supervision?.supervision;
      if (!request || !supervision || ledger.cleanupTerminal
        || request.recordType !== 'ATTEMPT_5_PREFLIGHT_CLEANUP_REQUEST'
        || request.schemaVersion !== 1 || request.attemptId !== 'attempt-5'
        || request.ownershipDigest !== ledger.resources.ownershipDigest
        || request.groupStopped !== true || request.childClosed !== true
        || request.stdoutClosed !== true || request.stderrClosed !== true
        || request.fd3Closed !== true || request.callbacksSealed !== true
        || supervision.groupStopped !== true || supervision.childClosed !== true
        || supervision.stdoutClosed !== true || supervision.stderrClosed !== true
        || supervision.fd3Closed !== true || supervision.callbacksSealed !== true
        || supervision.quiescent !== true) throw new Error('PREFLIGHT_CLEANUP_NOT_ELIGIBLE');
      ledger.cleanupTerminal = true;
      const cleaned = await invoke(capabilities.revalidateAndCleanupOwnedResources, deepFreeze({
        recordType: 'ATTEMPT_5_PREFLIGHT_OWNED_CLEANUP_REQUEST', schemaVersion: 1,
        attemptId: 'attempt-5', ownershipDigest: ledger.resources.ownershipDigest,
        explicitTargetsOnly: true, force: false, receiptIsTarget: false, proofIsTarget: false,
        confirmAbsent: true, fsyncAncestor: true,
      }));
      const facts = cleaned.ok ? parseCleanup(cleaned.value) : null;
      if (!facts) return unknownCleanup('CLEANUP_OBSERVATION_INVALID');
      const nominalRevalidation = REVALIDATION_KEYS.filter(key => key !== 'forceUsed')
        .every(key => facts.revalidation[key] === true) && facts.revalidation.forceUsed === false;
      if (!nominalRevalidation || facts.cleanup.status !== 'REMOVED_CONFIRMED'
        || facts.cleanup.identityRevalidated !== true
        || facts.cleanup.groupStoppedBeforeRemoval !== true
        || facts.cleanup.tempArtifactsAbsent !== true || facts.cleanup.forceUsed !== false
        || facts.cleanup.failureCode !== null) return unknownCleanup('OWNERSHIP_REVALIDATION_FAILED');
      return facts.cleanup;
    },
  };
  return deepFreeze(ports);
}
