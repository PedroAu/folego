// Disconnected literal-spawn core plus an explicitly unavailable wrapper.
// Only the injected core models spawning with doubles; the wrapper has no effects.
import { types as utilTypes } from 'node:util';

export const ATTEMPT5_DARWIN_LITERAL_SPAWN = deepFreeze({
  executable: '/usr/bin/sandbox-exec',
  argvRoles: ['-f', 'PROFILE_PATH', 'NODE_REALPATH', 'HELPER_REALPATH',
    '--owned-seatbelt-preflight-child', 'CANONICAL_ROOT'],
  environmentKeys: ['TMPDIR', 'TMP', 'TEMP', 'WRANGLER_SEND_METRICS',
    'CLOUDFLARE_CF_FETCH_ENABLED'],
  stdio: ['ignore', 'pipe', 'pipe', 'duplex'], fd4PlusInherited: false,
  shell: false, detached: true,
});

const REQUEST_KEYS = Object.freeze(['recordType', 'schemaVersion', 'attemptId', 'ownershipDigest',
  'profileInstanceSha256', 'profilePath', 'nodeRealpath', 'helperRealpath', 'canonicalRoot',
  'environment']);
const ENV_KEYS = ATTEMPT5_DARWIN_LITERAL_SPAWN.environmentKeys;
const HANDLE_KEYS = Object.freeze(['handleBound', 'stdioBound', 'detached', 'childIdentityDigest',
  'groupIdentityDigest']);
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
  const result = Object.create(null);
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

function safePath(value) {
  return typeof value === 'string' && value.startsWith('/') && value.length <= 512
    && /^\/[A-Za-z0-9._ /:-]+$/.test(value) && !value.split('/').includes('..');
}

function parseRequest(value) {
  const request = closedRecord(value, REQUEST_KEYS);
  if (!request || request.recordType !== 'ATTEMPT_5_DARWIN_SPAWN_REQUEST'
    || request.schemaVersion !== 1 || request.attemptId !== 'attempt-5'
    || !hex(request.ownershipDigest) || !hex(request.profileInstanceSha256)
    || ![request.profilePath, request.nodeRealpath, request.helperRealpath, request.canonicalRoot]
      .every(safePath)) return null;
  const environment = closedRecord(request.environment, ENV_KEYS);
  if (!environment || !safePath(environment.TMPDIR) || environment.TMP !== environment.TMPDIR
    || environment.TEMP !== environment.TMPDIR || environment.WRANGLER_SEND_METRICS !== 'false'
    || environment.CLOUDFLARE_CF_FETCH_ENABLED !== 'false') return null;
  return { ...request, environment };
}

function output(outcome, reasonCode, values = {}) {
  return deepFreeze(Object.assign(Object.create(null), {
    recordType: 'ATTEMPT_5_DARWIN_SPAWN_RESULT', schemaVersion: 1, outcome, reasonCode,
    spawnOrdinal: 1, childIdentityDigest: null, groupIdentityDigest: null, detached: false,
    staticImplementationAuthorized: false, gateBRealAuthorized: false,
    converterPreflightAuthorized: false, converterGateAuthorized: false,
    executionAuthorized: false, automaticRerunAllowed: false, committedPass: false,
    ...values,
  }));
}

async function invokeSpawn(fn, model) {
  try {
    const candidate = fn(model);
    if (utilTypes.isPromise(candidate)) {
      return await Promise.prototype.then.call(candidate, value => value);
    }
    const own = descriptors(candidate);
    if (!own || Object.hasOwn(own, 'then')) return null;
    return candidate;
  } catch {
    return null;
  }
}

export function createAttempt5DarwinSpawnCore(configuration) {
  const config = closedRecord(configuration, ['spawn']);
  if (!config || typeof config.spawn !== 'function' || utilTypes.isProxy(config.spawn)) {
    throw new TypeError('DARWIN_SPAWN_CONFIG_INVALID');
  }
  let attempted = false;
  return Object.freeze({
    async spawnOwnedChild(untrustedRequest) {
      if (attempted) return output('BLOCKED_NOT_AUTHORIZED', 'SPAWN_ALREADY_ATTEMPTED');
      const request = parseRequest(untrustedRequest);
      if (!request) return output('BLOCKED_NOT_AUTHORIZED', 'SPAWN_REQUEST_INVALID');
      attempted = true;
      const model = deepFreeze({ executable: ATTEMPT5_DARWIN_LITERAL_SPAWN.executable,
        argv: ['-f', request.profilePath, request.nodeRealpath, request.helperRealpath,
          '--owned-seatbelt-preflight-child', request.canonicalRoot],
        environment: { ...request.environment }, cwd: request.canonicalRoot,
        stdio: [...ATTEMPT5_DARWIN_LITERAL_SPAWN.stdio], fd4PlusInherited: false,
        shell: false, detached: true, ownershipDigest: request.ownershipDigest,
        profileInstanceSha256: request.profileInstanceSha256 });
      const candidate = await invokeSpawn(config.spawn, model);
      if (candidate === null) return output('BLOCKED_NOT_AUTHORIZED', 'SPAWN_SYSCALL_FAILED');
      const facts = closedRecord(candidate, HANDLE_KEYS);
      if (!facts || facts.handleBound !== true || facts.stdioBound !== true || facts.detached !== true
        || !hex(facts.childIdentityDigest) || !hex(facts.groupIdentityDigest)) {
        return output('BLOCKED_NOT_AUTHORIZED', 'SPAWN_HANDLE_INVALID');
      }
      return output('CHILD_SPAWNED_NOT_AUTHORIZED', null, {
        childIdentityDigest: facts.childIdentityDigest,
        groupIdentityDigest: facts.groupIdentityDigest, detached: true,
      });
    },
  });
}

export function createAttempt5DarwinSpawnWrapper(...args) {
  if (args.length) throw new TypeError('DARWIN_SPAWN_WRAPPER_OVERRIDE_FORBIDDEN');
  // Do not inspect requests or this, create a core, or manufacture child/group facts.
  return Object.freeze({
    spawnOwnedChild: async () => output('BLOCKED_NOT_AUTHORIZED', 'CAPABILITY_UNAVAILABLE', {
      spawnOrdinal: 0,
    }),
  });
}
