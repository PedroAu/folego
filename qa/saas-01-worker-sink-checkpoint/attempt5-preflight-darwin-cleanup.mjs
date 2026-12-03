// Disconnected cleanup model. Revalidation followed by unlink is not atomic;
// this core requires separately observed quiescence, ownership and exclusion.
import { types } from 'node:util';
import { closedAttempt5Record as record, exactAttempt5Functions, attempt5OpaqueHandle,
  invokeAttempt5Double, attempt5Result, parseAttempt5Identity, sameAttempt5Identity } from './attempt5-preflight-darwin-file-identity.mjs';
const PORTS = Object.freeze(['observeQuiescence', 'openOwnedLedger', 'revalidateLedger',
  'enumerateOwnedExact', 'unlinkOwnedLeafAt', 'removeOwnedDirectoryAt', 'observeAbsence', 'fsyncParentDirectory']);
const QUIESCENCE_KEYS = Object.freeze(['childClosed', 'stdoutEnd', 'stdoutClose', 'stderrEnd', 'stderrClose',
  'fd3End', 'fd3Close', 'callbacksSealed', 'groupAbsenceStable', 'exclusiveOwnership', 'noAliases', 'noConcurrentWriters']);
const ENTRY_KEYS = Object.freeze(['handle', 'parentHandle', 'component', 'kind', 'identity', 'role']);
const COMPONENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,254}$/;

function entries(value, root) {
  if (!value || types.isProxy(value) || !Array.isArray(value)
    || Object.getPrototypeOf(value) !== Array.prototype || !Object.isFrozen(value)) return null;
  const own = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(own).length !== value.length + 1 || value.length > 256
    || Reflect.ownKeys(own).some(key => !Object.hasOwn(own[key], 'value'))) return null;
  const handles = new Set([root]); const allHandles = new Set([root]); const names = new Map(); const out = [];
  for (let i = 0; i < value.length; i++) {
    const e = record(own[String(i)]?.value, ENTRY_KEYS);
    const id = e && parseAttempt5Identity(e.identity);
    if (!e || !attempt5OpaqueHandle(e.handle) || !attempt5OpaqueHandle(e.parentHandle)
      || allHandles.has(e.handle) || !handles.has(e.parentHandle) || e.role !== 'RESOURCE'
      || typeof e.component !== 'string' || !COMPONENT.test(e.component)
      || /receipt|proof|authority/i.test(e.component) || !['LEAF', 'DIRECTORY'].includes(e.kind)
      || !id || id.type !== (e.kind === 'LEAF' ? 'REGULAR' : 'DIRECTORY')
      || (e.kind === 'LEAF' && (id.nlink !== 1 || id.mode !== 0o600))
      || (e.kind === 'DIRECTORY' && id.mode !== 0o700)) return null;
    if (!names.has(e.parentHandle)) names.set(e.parentHandle, new Set());
    const siblings = names.get(e.parentHandle);
    if (siblings.has(e.component)) return null;
    siblings.add(e.component);
    // Only directories may be parents of subsequent ledger entries.
    allHandles.add(e.handle);
    if (e.kind === 'DIRECTORY') handles.add(e.handle);
    out.push(Object.freeze(e));
  }
  return out;
}

export function createAttempt5DarwinCleanupCore(configuration) {
  const config = record(configuration, ['syscalls']);
  const sys = config && exactAttempt5Functions(config.syscalls, PORTS);
  if (!sys) throw new TypeError('CLEANUP_CONFIG_INVALID');
  let attempted = false;
  return Object.freeze({
    async cleanupOwned(...args) {
      let removed = 0; let count = 0;
      const result = (ok, reason) => attempt5Result(ok ? 'CLEANUP_FACTS_CLOSED_NOT_AUTHORIZED' : 'BLOCKED_NOT_AUTHORIZED', reason,
        { removedObjects: removed, registeredObjects: count, residualObjects: ok ? 0 : null, residualPreserved: !ok, atomicCompareDelete: false });
      if (attempted) return result(false, 'ALREADY_ATTEMPTED');
      attempted = true;
      if (args.length) return result(false, 'CLEANUP_REQUEST_INVALID');
      const invoke = async (name, arg, keys) => record((await invokeAttempt5Double(sys[name], arg)).value, keys);
      const quiet = await invoke('observeQuiescence', Object.freeze({}), QUIESCENCE_KEYS);
      if (!quiet || QUIESCENCE_KEYS.some(k => quiet[k] !== true)) return result(false, 'QUIESCENCE_UNPROVEN');
      const ledger = await invoke('openOwnedLedger', Object.freeze({}), ['handle', 'entries', 'owned', 'exclusive']);
      if (!ledger || !attempt5OpaqueHandle(ledger.handle) || ledger.owned !== true || ledger.exclusive !== true) return result(false, 'OWNERSHIP_UNPROVEN');
      const owned = entries(ledger.entries, ledger.handle);
      if (!owned) return result(false, 'LEDGER_INVALID');
      count = owned.length;
      const input = Object.freeze({ handle: ledger.handle, force: false });
      const revalidate = async () => {
        const v = await invoke('revalidateLedger', input, ['stable', 'exclusive', 'noConcurrentWriters']);
        return !!v && v.stable === true && v.exclusive === true && v.noConcurrentWriters === true;
      };
      if (!await revalidate()) return result(false, 'LEDGER_DRIFT');
      const observed = await invoke('enumerateOwnedExact', input, ['complete', 'entries']);
      const actual = observed && entries(observed.entries, ledger.handle);
      if (!actual || observed.complete !== true || actual.length !== owned.length
        || owned.some((e, i) => e.handle !== actual[i].handle || e.parentHandle !== actual[i].parentHandle
          || e.component !== actual[i].component || e.kind !== actual[i].kind
          || !sameAttempt5Identity(e.identity, actual[i].identity))) return result(false, 'UNKNOWN_ENTRY_OR_DRIFT');
      // Reverse ledger order is postorder because each parent precedes children.
      for (const e of [...owned].reverse()) {
        if (!await revalidate()) return result(false, 'EXCLUSION_OR_IDENTITY_LOST');
        const outcome = await invoke(e.kind === 'LEAF' ? 'unlinkOwnedLeafAt' : 'removeOwnedDirectoryAt',
          Object.freeze({ handle: e.handle, parentHandle: e.parentHandle, component: e.component,
            identity: e.identity, force: false }), ['removed']);
        if (outcome?.removed !== true) return result(false, 'REMOVAL_UNKNOWN');
        removed++;
      }
      if ((await invoke('observeAbsence', input, ['absent']))?.absent !== true) return result(false, 'ABSENCE_UNPROVEN');
      if ((await invoke('fsyncParentDirectory', input, ['synced']))?.synced !== true) return result(false, 'CLEANUP_DURABILITY_UNKNOWN');
      return result(true, null);
    },
  });
}

export function createAttempt5DarwinCleanupWrapper(...args) {
  if (args.length) throw new TypeError('CLEANUP_CONFIGURATION_FORBIDDEN');
  return Object.freeze({ cleanupOwned: () => attempt5Result('BLOCKED_NOT_AUTHORIZED', 'CAPABILITY_UNAVAILABLE', { atomicCompareDelete: false }) });
}
