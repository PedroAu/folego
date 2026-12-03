// Disconnected receipt model, not a filesystem adapter. O_EXCL is an exact
// double contract; a JS latch alone does not prove cross-process exclusion.
import { Buffer } from 'node:buffer';
import { closedAttempt5Record as record, exactAttempt5Functions, attempt5OpaqueHandle,
  invokeAttempt5Double, attempt5Result } from './attempt5-preflight-darwin-file-identity.mjs';
const PORTS = Object.freeze(['openReceiptParent', 'createReceiptExclusiveAt', 'writeAllBounded',
  'fsyncOwnedFile', 'closeObserved', 'fsyncParentDirectory']);
const FLAGS = Object.freeze(['O_CREAT', 'O_EXCL', 'O_WRONLY', 'O_NOFOLLOW', 'O_CLOEXEC']);
const COMPONENT = 'preflight-consumed-v1.receipt';

export function createAttempt5DarwinReceiptCore(configuration) {
  const config = record(configuration, ['syscalls']);
  const sys = config && exactAttempt5Functions(config.syscalls, PORTS);
  if (!sys) throw new TypeError('RECEIPT_CONFIG_INVALID');
  let attempted = false;
  return Object.freeze({
    async consumeReceipt(untrusted) {
      const result = (outcome, reasonCode) => attempt5Result(outcome, reasonCode, { retainedAlways: true });
      if (attempted) return result('BLOCKED_NOT_AUTHORIZED', 'ALREADY_ATTEMPTED');
      attempted = true; // OPEN_ATTEMPT_LATCHED, before validation or first await.
      const req = record(untrusted, ['authoritySha256']);
      if (!req || typeof req.authoritySha256 !== 'string' || !/^[a-f0-9]{64}$/.test(req.authoritySha256)) {
        return result('BLOCKED_NOT_AUTHORIZED', 'RECEIPT_REQUEST_INVALID');
      }
      const invoke = async (name, arg, keys) => record((await invokeAttempt5Double(sys[name], arg)).value, keys);
      const parent = await invoke('openReceiptParent', Object.freeze({}), ['handle', 'ancestryValidated', 'exclusiveOwner']);
      if (!parent || !attempt5OpaqueHandle(parent.handle) || parent.ancestryValidated !== true || parent.exclusiveOwner !== true) {
        if (parent && attempt5OpaqueHandle(parent.handle)) {
          await invoke('closeObserved', Object.freeze({ handle: parent.handle }), ['closed']);
        }
        return result('BLOCKED_NOT_AUTHORIZED', 'RECEIPT_PARENT_UNAVAILABLE');
      }
      let leaf = null; let reason = 'ONE_SHOT_DURABILITY_UNKNOWN'; let durable = false; let leafClosed = false;
      try {
        const opened = await invoke('createReceiptExclusiveAt', Object.freeze({ parentHandle: parent.handle,
          component: COMPONENT, flags: FLAGS, mode: 0o600 }), ['outcome', 'handle']);
        if (opened?.outcome === 'EEXIST' && opened.handle === null) { reason = 'RECEIPT_REPLAY'; throw 0; }
        if (opened && attempt5OpaqueHandle(opened.handle) && opened.handle !== parent.handle) leaf = opened.handle;
        if (!opened || opened.outcome !== 'OPENED' || !leaf) throw 0;
        const bytes = Buffer.from(`${JSON.stringify({ recordType: 'ATTEMPT_5_RECEIPT_CONSUMPTION',
          schemaVersion: 1, authoritySha256: req.authoritySha256 })}\n`);
        const written = await invoke('writeAllBounded', Object.freeze({ handle: leaf, bytes,
          maximumBytes: 2_048 }), ['bytesWritten']);
        if (!written || written.bytesWritten !== bytes.length) throw 0;
        if ((await invoke('fsyncOwnedFile', Object.freeze({ handle: leaf }), ['synced']))?.synced !== true) throw 0;
        // Close is attempted once. Unknown close is never retried on a reused FD.
        leafClosed = true;
        if ((await invoke('closeObserved', Object.freeze({ handle: leaf }), ['closed']))?.closed !== true) throw 0;
        if ((await invoke('fsyncParentDirectory', Object.freeze({ handle: parent.handle }), ['synced']))?.synced !== true) throw 0;
        durable = true;
      } catch { durable = false; }
      if (leaf && !leafClosed) {
        await invoke('closeObserved', Object.freeze({ handle: leaf }), ['closed']);
      }
      if ((await invoke('closeObserved', Object.freeze({ handle: parent.handle }), ['closed']))?.closed !== true) durable = false;
      return durable ? result('DURABLE_CONSUMED_NOT_AUTHORIZED', null) : result('BLOCKED_NOT_AUTHORIZED', reason);
    },
  });
}

export function createAttempt5DarwinReceiptWrapper(...args) {
  if (args.length) throw new TypeError('RECEIPT_CONFIGURATION_FORBIDDEN');
  return Object.freeze({ consumeReceipt: () => attempt5Result('BLOCKED_NOT_AUTHORIZED', 'CAPABILITY_UNAVAILABLE', { retainedAlways: true }) });
}
