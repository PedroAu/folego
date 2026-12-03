// Disconnected descriptor-relative model. Internal boundaries are shared by the
// other new cores. No function here opens an OS descriptor or accepts a path.
import { Buffer } from 'node:buffer';
import { types } from 'node:util';

const ID_KEYS = Object.freeze(['dev', 'ino', 'type', 'uid', 'gid', 'mode', 'nlink',
  'size', 'mtimeNs', 'ctimeNs', 'atimeNs']);
const SYSCALLS = Object.freeze(['openAncestry', 'openLeafAt', 'fstatIdentity',
  'fstatatIdentityNoFollow', 'readBounded', 'revalidateAncestry', 'closeObserved']);
const MAX_U64 = 18446744073709551615n;

/** Inspect descriptors only after rejecting proxies; never invokes getters. */
export function closedAttempt5Record(value, keys) {
  if (!value || typeof value !== 'object' || types.isProxy(value)) return null;
  try {
    const proto = Object.getPrototypeOf(value);
    if ((proto !== null && proto !== Object.prototype) || !Object.isFrozen(value)) return null;
    const own = Object.getOwnPropertyDescriptors(value);
    if (Reflect.ownKeys(own).length !== keys.length) return null;
    const out = Object.create(null);
    for (const key of keys) {
      const d = own[key];
      if (!d || !Object.hasOwn(d, 'value') || !d.enumerable) return null;
      out[key] = d.value;
    }
    return out;
  } catch { return null; }
}

export function exactAttempt5Functions(value, names) {
  const record = closedAttempt5Record(value, names);
  if (!record || names.some(name => typeof record[name] !== 'function'
    || types.isProxy(record[name]))) return null;
  for (const name of names) {
    // Reject callback decorations that could turn these internal ports into
    // executable caller records. Standard function metadata is inert.
    const own = Object.getOwnPropertyDescriptors(record[name]);
    if (Reflect.ownKeys(own).some(key => !['name', 'length', 'prototype', 'caller', 'arguments'].includes(key)
      || !Object.hasOwn(own[key], 'value'))) return null;
  }
  return Object.freeze(record);
}

export function attempt5Result(outcome, reasonCode, facts = {}) {
  return Object.freeze(Object.assign(Object.create(null), {
    outcome, reasonCode, ...facts, runInput: null,
    staticImplementationAuthorized: false, gateBRealAuthorized: false,
    gateCWiringAuthorized: false, keyGenerationAuthorized: false,
    trustRootInstallationAuthorized: false, nativeCompileAuthorized: false,
    nativeExecutionAuthorized: false, smokeAuthorized: false,
    converterPreflightAuthorized: false, converterGateAuthorized: false,
    executionAuthorized: false, automaticRerunAllowed: false, committedPass: false,
  }));
}

/** Box results so an untrusted thenable is never returned from an async function. */
export async function invokeAttempt5Double(fn, argument) {
  try {
    let value = fn(argument);
    if (value && (typeof value === 'object' || typeof value === 'function')) {
      if (types.isProxy(value)) return { value: null };
      if (types.isPromise(value)) {
        const own = Object.getOwnPropertyDescriptors(value);
        // Native promises may carry runtime async-context symbol data. Treat
        // them opaquely; reject executable decorations and string overrides.
        if (Object.getPrototypeOf(value) !== Promise.prototype
          || Reflect.ownKeys(own).some(k => typeof k === 'string'
            || !Object.hasOwn(own[k], 'value'))) return { value: null };
        const boxed = await Promise.prototype.then.call(value, item => ({ value: item }));
        value = boxed.value;
      }
      if (value && (typeof value === 'object' || typeof value === 'function')) {
        if (types.isProxy(value)) return { value: null };
        const proto = Object.getPrototypeOf(value);
        if (proto !== Object.prototype && proto !== null && !Array.isArray(value)) return { value: null };
        if (Object.hasOwn(Object.getOwnPropertyDescriptors(value), 'then')) return { value: null };
      }
    }
    return { value };
  } catch { return { value: null }; }
}

export function copyAttempt5Bytes(value, limit) {
  if (!value || typeof value !== 'object' || types.isProxy(value) || !types.isUint8Array(value)) return null;
  try {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Buffer.prototype && proto !== Uint8Array.prototype) return null;
    const own = Object.getOwnPropertyDescriptors(value);
    if (Reflect.ownKeys(own).some(key => typeof key !== 'string' || !/^(0|[1-9][0-9]*)$/.test(key)
      || !Object.hasOwn(own[key], 'value'))) return null;
    const backing = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), 'buffer').get.call(value);
    if (types.isSharedArrayBuffer(backing)) return null;
    const length = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), 'byteLength').get.call(value);
    if (length > limit) return null;
    return Buffer.from(Uint8Array.prototype.slice.call(value));
  } catch { return null; }
}

export function attempt5OpaqueHandle(value) {
  return closedAttempt5Record(value, []) !== null && Object.getPrototypeOf(value) === null;
}

export function attempt5Uint64(value) {
  return typeof value === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(value) && BigInt(value) <= MAX_U64;
}

export function parseAttempt5Identity(value) {
  const id = closedAttempt5Record(value, ID_KEYS);
  if (!id || !['REGULAR', 'DIRECTORY'].includes(id.type)
    || ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs', 'atimeNs'].some(k => !attempt5Uint64(id[k]))
    || ['uid', 'gid', 'mode', 'nlink'].some(k => !Number.isSafeInteger(id[k]) || id[k] < 0)
    || id.uid > 0xffffffff || id.gid > 0xffffffff || id.mode > 0o7777 || id.nlink < 1
    || id.nlink > 0xffffffff) return null;
  return Object.freeze(id);
}

export function sameAttempt5Identity(left, right) {
  const a = parseAttempt5Identity(left); const b = parseAttempt5Identity(right);
  return !!a && !!b && ID_KEYS.filter(k => k !== 'atimeNs').every(k => a[k] === b[k]);
}

export function attempt5InstalledIdentity(value, administrativeGid, byteLength) {
  const id = parseAttempt5Identity(value);
  return !!id && id.type === 'REGULAR' && id.uid === 0 && id.gid === administrativeGid
    && id.mode === 0o444 && id.nlink === 1 && id.size === String(byteLength);
}

/** One attempt per closure, including invalid requests; both descriptors close. */
export function createAttempt5DarwinFileIdentityCore(configuration) {
  const config = closedAttempt5Record(configuration, ['syscalls', 'administrativeGid']);
  const sys = config && exactAttempt5Functions(config.syscalls, SYSCALLS);
  if (!sys || !Number.isSafeInteger(config.administrativeGid) || config.administrativeGid < 0
    || config.administrativeGid > 0xffffffff) throw new TypeError('FILE_IDENTITY_CONFIG_INVALID');
  let attempted = false;
  return Object.freeze({
    async readInstallationFile(untrusted) {
      if (attempted) return attempt5Result('BLOCKED_NOT_AUTHORIZED', 'ALREADY_ATTEMPTED');
      attempted = true;
      const request = closedAttempt5Record(untrusted, ['slot']);
      if (!request || !['TRUST_ROOT', 'INSTALLATION_MANIFEST'].includes(request.slot)) {
        return attempt5Result('BLOCKED_NOT_AUTHORIZED', 'IDENTITY_REQUEST_INVALID');
      }
      const input = Object.freeze({ slot: request.slot });
      let parent = null; let leaf = null; let valid = false; let byteLength = 0;
      const invoke = async (name, args, keys) => closedAttempt5Record((await invokeAttempt5Double(sys[name], args)).value, keys);
      try {
        const ancestry = await invoke('openAncestry', input, ['handle', 'rootOwned', 'noWritableAcl', 'mountStable', 'descriptorRelative']);
        if (!ancestry || !attempt5OpaqueHandle(ancestry.handle)) throw 0;
        parent = ancestry.handle;
        if (['rootOwned', 'noWritableAcl', 'mountStable', 'descriptorRelative'].some(k => ancestry[k] !== true)) throw 0;
        const opened = await invoke('openLeafAt', Object.freeze({ parentHandle: parent, slot: request.slot,
          flags: Object.freeze(['O_RDONLY', 'O_NOFOLLOW', 'O_CLOEXEC']) }), ['handle']);
        if (!opened || !attempt5OpaqueHandle(opened.handle) || opened.handle === parent) throw 0;
        leaf = opened.handle;
        const before = (await invokeAttempt5Double(sys.fstatIdentity, Object.freeze({ handle: leaf }))).value;
        const initial = parseAttempt5Identity(before);
        if (!initial || BigInt(initial.size) > 16_384n
          || !attempt5InstalledIdentity(before, config.administrativeGid, Number(initial.size))) throw 0;
        const read = await invoke('readBounded', Object.freeze({ handle: leaf, maximumBytes: 16_384 }), ['bytes', 'complete']);
        const bytes = read && copyAttempt5Bytes(read.bytes, 16_384);
        if (!bytes || read.complete !== true || bytes.length !== Number(initial.size)) throw 0;
        byteLength = bytes.length; bytes.fill(0);
        const after = (await invokeAttempt5Double(sys.fstatIdentity, Object.freeze({ handle: leaf }))).value;
        const entry = (await invokeAttempt5Double(sys.fstatatIdentityNoFollow, Object.freeze({ parentHandle: parent,
          slot: request.slot, flags: Object.freeze(['AT_SYMLINK_NOFOLLOW']) }))).value;
        const stable = await invoke('revalidateAncestry', Object.freeze({ handle: parent }), ['stable']);
        valid = sameAttempt5Identity(before, after) && sameAttempt5Identity(after, entry) && stable?.stable === true;
      } catch { valid = false; }
      for (const handle of [leaf, parent]) {
        if (handle) {
          const close = await invoke('closeObserved', Object.freeze({ handle }), ['closed']);
          if (close?.closed !== true) valid = false;
        }
      }
      return valid ? attempt5Result('IDENTITY_REVALIDATED_NOT_AUTHORIZED', null, { byteLength })
        : attempt5Result('BLOCKED_NOT_AUTHORIZED', 'IDENTITY_UNAVAILABLE');
    },
  });
}

export function createAttempt5DarwinFileIdentityWrapper(...args) {
  if (args.length) throw new TypeError('FILE_IDENTITY_CONFIGURATION_FORBIDDEN');
  return Object.freeze({ readInstallationFile: () => attempt5Result('BLOCKED_NOT_AUTHORIZED', 'CAPABILITY_UNAVAILABLE') });
}
