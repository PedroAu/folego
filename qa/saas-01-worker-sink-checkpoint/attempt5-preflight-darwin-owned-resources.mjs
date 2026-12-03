// Disconnected owned-resource/profile core. All filesystem-like effects are
// exact frozen doubles; this module contains no filesystem or Seatbelt loader.
import { types as utilTypes } from 'node:util';

export const ATTEMPT5_DARWIN_OWNED_RESOURCE_SYSCALLS = Object.freeze([
  'randomToken', 'sha256', 'materializeOwnedTree', 'cleanupPartialOwnedTree',
]);

const REQUEST_KEYS = Object.freeze(['recordType', 'schemaVersion', 'attemptId', 'authoritySha256',
  'canonicalRoot', 'profileLiterals']);
const LITERAL_KEYS = Object.freeze(['ownedRoot', 'allowCanary', 'denyRoot']);
const MATERIALIZED_KEYS = Object.freeze(['outcome', 'ownershipDigest', 'registeredObjects',
  'identitiesRevalidated']);
const CLEANUP_KEYS = Object.freeze(['outcome', 'removedObjects']);
const HEX = /^[a-f0-9]{64}$/;
const TOKEN = /^[A-Za-z0-9_]{16,128}$/;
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
  const result = Object.create(null);
  for (const key of keys) {
    const descriptor = own[key];
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) return null;
    result[key] = descriptor.value;
  }
  return result;
}

function exactFunctions(value) {
  const record = closedRecord(value, ATTEMPT5_DARWIN_OWNED_RESOURCE_SYSCALLS);
  if (!record) return null;
  for (const key of ATTEMPT5_DARWIN_OWNED_RESOURCE_SYSCALLS) {
    if (typeof record[key] !== 'function' || utilTypes.isProxy(record[key])) return null;
  }
  return record;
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

function safePath(value) {
  return typeof value === 'string' && value.startsWith('/') && value.length <= 512
    && /^\/[A-Za-z0-9._ /:-]+$/.test(value) && !value.split('/').includes('..');
}

function parseRequest(value) {
  const request = closedRecord(value, REQUEST_KEYS);
  if (!request || request.recordType !== 'ATTEMPT_5_DARWIN_OWNED_RESOURCES_REQUEST'
    || request.schemaVersion !== 1 || request.attemptId !== 'attempt-5'
    || !hex(request.authoritySha256) || !safePath(request.canonicalRoot)) return null;
  const literals = closedRecord(request.profileLiterals, LITERAL_KEYS);
  if (!literals || LITERAL_KEYS.some(key => !safePath(literals[key]))) return null;
  return { ...request, profileLiterals: literals };
}

function authFlags() {
  return { staticImplementationAuthorized: false, gateBRealAuthorized: false,
    converterPreflightAuthorized: false, converterGateAuthorized: false,
    executionAuthorized: false, automaticRerunAllowed: false, committedPass: false };
}

function output(outcome, reasonCode, values = {}) {
  return deepFreeze(Object.assign(Object.create(null), {
    recordType: 'ATTEMPT_5_DARWIN_OWNED_RESOURCES_RESULT', schemaVersion: 1,
    outcome, reasonCode, ownershipDigest: null, profilePolicySha256: null,
    profileInstanceSha256: null, registeredObjects: 0, identitiesRevalidated: false,
    ...values, ...authFlags(),
  }));
}

function invokeSync(fn, argument) {
  try {
    const value = fn(argument);
    if (utilTypes.isPromise(value)) return null;
    if (value && typeof value === 'object') {
      const own = descriptors(value);
      if (!own || Object.hasOwn(own, 'then')) return null;
    }
    return value;
  } catch {
    return null;
  }
}

async function invokeAsync(fn, argument) {
  try {
    const value = fn(argument);
    if (utilTypes.isPromise(value)) return await Promise.prototype.then.call(value, item => item);
    if (value && typeof value === 'object') {
      const own = descriptors(value);
      if (own && Object.hasOwn(own, 'then')) return null;
    }
    return value;
  } catch {
    return null;
  }
}

function buildPolicyTemplate() {
  return '(version 1)\n(deny default)\n'
    + '(allow file-read* (literal "${ALLOW_CANARY}"))\n'
    + '(allow file-write* (subpath "${OWNED_ROOT}"))\n'
    + '(deny file-read* file-write* (subpath "${DENY_ROOT}"))\n';
}

function renderProfile(template, literals) {
  return template.replace('${ALLOW_CANARY}', literals.allowCanary)
    .replace('${OWNED_ROOT}', literals.ownedRoot)
    .replace('${DENY_ROOT}', literals.denyRoot);
}

export function createAttempt5DarwinOwnedResourcesCore(configuration) {
  const config = closedRecord(configuration, ['syscalls']);
  const syscalls = config && exactFunctions(config.syscalls);
  if (!syscalls) throw new TypeError('OWNED_RESOURCES_CONFIG_INVALID');
  let attempted = false;

  return Object.freeze({
    async prepareOwnedResources(untrustedRequest) {
      if (attempted) return output('BLOCKED_NOT_AUTHORIZED', 'OWNED_RESOURCES_ALREADY_ATTEMPTED');
      const request = parseRequest(untrustedRequest);
      if (!request) return output('BLOCKED_NOT_AUTHORIZED', 'OWNED_RESOURCES_REQUEST_INVALID');
      attempted = true;
      const token = invokeSync(syscalls.randomToken);
      if (typeof token !== 'string' || !TOKEN.test(token)) {
        return output('BLOCKED_NOT_AUTHORIZED', 'RANDOM_TOKEN_INVALID');
      }
      const policyTemplate = buildPolicyTemplate();
      const profile = renderProfile(policyTemplate, request.profileLiterals);
      const policyDigest = invokeSync(syscalls.sha256, policyTemplate);
      const renderedProfileDigest = invokeSync(syscalls.sha256, profile);
      const instanceDigest = invokeSync(syscalls.sha256,
        `instance:${policyDigest}:${renderedProfileDigest}:${profile}:${request.authoritySha256}`
        + `:${token}:${request.canonicalRoot}:${request.profileLiterals.ownedRoot}`
        + `:${request.profileLiterals.allowCanary}:${request.profileLiterals.denyRoot}`);
      if (!hex(policyDigest) || !hex(renderedProfileDigest) || !hex(instanceDigest)) {
        return output('BLOCKED_NOT_AUTHORIZED', 'PROFILE_DIGEST_INVALID');
      }
      if (policyDigest === instanceDigest) {
        return output('BLOCKED_NOT_AUTHORIZED', 'PROFILE_DIGEST_COLLISION');
      }
      const materialized = await invokeAsync(syscalls.materializeOwnedTree, deepFreeze({
        token, profile, canonicalRoot: request.canonicalRoot,
        profileLiterals: deepFreeze({ ...request.profileLiterals }),
      }));
      const facts = closedRecord(materialized, MATERIALIZED_KEYS);
      if (!facts || !['MATERIALIZED', 'PARTIAL'].includes(facts.outcome)
        || !hex(facts.ownershipDigest) || !Number.isSafeInteger(facts.registeredObjects)
        || facts.registeredObjects < 0 || typeof facts.identitiesRevalidated !== 'boolean') {
        return output('BLOCKED_NOT_AUTHORIZED', 'OWNED_RESOURCES_FACTS_INVALID');
      }
      if (facts.outcome === 'PARTIAL' || facts.identitiesRevalidated !== true) {
        const cleanup = await invokeAsync(syscalls.cleanupPartialOwnedTree, deepFreeze({
          token, ownershipDigest: facts.ownershipDigest,
          registeredObjects: facts.registeredObjects, force: false,
        }));
        closedRecord(cleanup, CLEANUP_KEYS);
        return output('BLOCKED_NOT_AUTHORIZED', 'OWNED_RESOURCES_PARTIAL', {
          ownershipDigest: facts.ownershipDigest, profilePolicySha256: policyDigest,
          profileInstanceSha256: instanceDigest, registeredObjects: facts.registeredObjects,
        });
      }
      return output('OWNED_RESOURCES_PREPARED_NOT_AUTHORIZED', null, {
        ownershipDigest: facts.ownershipDigest, profilePolicySha256: policyDigest,
        profileInstanceSha256: instanceDigest, registeredObjects: facts.registeredObjects,
        identitiesRevalidated: true,
      });
    },
  });
}
