// Disconnected trust-installation validation. Every observation is an exact
// frozen double, including the independent administrative antirollback state.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';
import { ATTEMPT5_ED25519_DOMAIN, attempt5PublicEd25519Key } from './attempt5-preflight-darwin-ed25519-core.mjs';
import { closedAttempt5Record as record, copyAttempt5Bytes, exactAttempt5Functions,
  attempt5InstalledIdentity, sameAttempt5Identity, attempt5Result,
  invokeAttempt5Double, attempt5Uint64 } from './attempt5-preflight-darwin-file-identity.mjs';

const PORTS = Object.freeze(['readInstallation', 'observeAdministrativeGeneration', 'revalidateInstallation']);
const BUNDLE_KEYS = Object.freeze(['recordType', 'schemaVersion', 'generation', 'entries']);
const ENTRY_KEYS = Object.freeze(['keyId', 'algorithm', 'publicSpkiDerHex', 'publicSpkiSha256',
  'issuedNotBefore', 'issuedNotAfter', 'status', 'purpose']);
const MANIFEST_KEYS = Object.freeze(['recordType', 'schemaVersion', 'generation', 'bundleSha256',
  'keys', 'helperSha256', 'buildIdentity', 'signingIdentity', 'policyVersion']);
const OBSERVATION_KEYS = Object.freeze(['bundleBytes', 'manifestBytes', 'rootBefore', 'rootAfter',
  'manifestBefore', 'manifestAfter', 'ancestry']);
const ANCESTRY_KEYS = Object.freeze(['rootOwned', 'noGroupOtherWrite', 'aclObserved', 'noWritableAcl', 'mountStable', 'descriptorRelative']);
const HEX = /^[a-f0-9]{64}$/;
const TOKEN = /^[A-Za-z0-9._:-]{1,128}$/;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hex = v => typeof v === 'string' && HEX.test(v);
const token = v => typeof v === 'string' && TOKEN.test(v);

function canonical(bytes, keys) {
  if (!bytes?.length || bytes[0] === 0xef || bytes.includes(0) || bytes.includes(13)
    || bytes.at(-1) !== 10 || bytes.subarray(0, -1).includes(10)) return null;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const v = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length
      || !Object.keys(v).every((key, i) => key === keys[i])
      || !Buffer.from(`${JSON.stringify(v)}\n`).equals(bytes)) return null;
    return v;
  } catch { return null; }
}

function keysExactly(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && Object.keys(value).every((k, i) => k === keys[i]);
}

function bundleValid(bundle) {
  if (!bundle || bundle.recordType !== 'ATTEMPT_5_GATE_B_TRUST_BUNDLE' || bundle.schemaVersion !== 1
    || !attempt5Uint64(bundle.generation) || bundle.generation === '0'
    || !Array.isArray(bundle.entries) || bundle.entries.length < 1 || bundle.entries.length > 4) return false;
  const ids = new Set();
  for (const entry of bundle.entries) {
    if (!keysExactly(entry, ENTRY_KEYS) || !token(entry.keyId) || ids.has(entry.keyId)
      || entry.algorithm !== 'Ed25519' || !attempt5PublicEd25519Key(entry.publicSpkiDerHex)
      || !hex(entry.publicSpkiSha256) || sha(Buffer.from(entry.publicSpkiDerHex, 'hex')) !== entry.publicSpkiSha256
      || typeof entry.issuedNotBefore !== 'string' || typeof entry.issuedNotAfter !== 'string'
      || !UTC.test(entry.issuedNotBefore) || !UTC.test(entry.issuedNotAfter)
      || !Number.isFinite(Date.parse(entry.issuedNotBefore)) || !Number.isFinite(Date.parse(entry.issuedNotAfter))
      || new Date(entry.issuedNotBefore).toISOString() !== entry.issuedNotBefore
      || new Date(entry.issuedNotAfter).toISOString() !== entry.issuedNotAfter
      || entry.issuedNotBefore >= entry.issuedNotAfter
      || !['active', 'retired', 'revoked'].includes(entry.status) || entry.purpose !== ATTEMPT5_ED25519_DOMAIN) return false;
    ids.add(entry.keyId);
  }
  return true;
}

function manifestValid(manifest, bundle, bundleSha256) {
  if (!manifest || manifest.recordType !== 'ATTEMPT_5_GATE_B_INSTALLATION_MANIFEST'
    || manifest.schemaVersion !== 1 || manifest.generation !== bundle.generation
    || manifest.bundleSha256 !== bundleSha256 || !hex(manifest.helperSha256)
    || !token(manifest.buildIdentity) || !token(manifest.signingIdentity) || manifest.policyVersion !== 1
    || !Array.isArray(manifest.keys) || manifest.keys.length !== bundle.entries.length) return false;
  return manifest.keys.every((key, i) => keysExactly(key, ['keyId', 'publicSpkiSha256'])
    && key.keyId === bundle.entries[i].keyId && key.publicSpkiSha256 === bundle.entries[i].publicSpkiSha256);
}

export function createAttempt5DarwinTrustRootCore(configuration) {
  const config = record(configuration, ['administrativeGid', 'syscalls']);
  const sys = config && exactAttempt5Functions(config.syscalls, PORTS);
  if (!sys || !Number.isSafeInteger(config.administrativeGid) || config.administrativeGid < 0
    || config.administrativeGid > 0xffffffff) throw new TypeError('TRUST_ROOT_CONFIG_INVALID');
  let attempted = false;
  return Object.freeze({
    async validateInstallation(...args) {
      const block = code => attempt5Result('BLOCKED_NOT_AUTHORIZED', code);
      if (attempted) return block('ALREADY_ATTEMPTED');
      attempted = true;
      if (args.length) return block('TRUST_UNAVAILABLE');
      const observed = record((await invokeAttempt5Double(sys.readInstallation,
        Object.freeze({ maximumBundleBytes: 16_384, maximumManifestBytes: 16_384 }))).value, OBSERVATION_KEYS);
      if (!observed) return block('TRUST_UNAVAILABLE');
      const bundleBytes = copyAttempt5Bytes(observed.bundleBytes, 16_384);
      const manifestBytes = copyAttempt5Bytes(observed.manifestBytes, 16_384);
      const ancestry = record(observed.ancestry, ANCESTRY_KEYS);
      if (!bundleBytes || !manifestBytes || !ancestry || ANCESTRY_KEYS.some(k => ancestry[k] !== true)
        || !attempt5InstalledIdentity(observed.rootBefore, config.administrativeGid, bundleBytes.length)
        || !attempt5InstalledIdentity(observed.manifestBefore, config.administrativeGid, manifestBytes.length)
        || !sameAttempt5Identity(observed.rootBefore, observed.rootAfter)
        || !sameAttempt5Identity(observed.manifestBefore, observed.manifestAfter)) return block('TRUST_UNAVAILABLE');
      const bundle = canonical(bundleBytes, BUNDLE_KEYS);
      const manifest = canonical(manifestBytes, MANIFEST_KEYS);
      const bundleSha256 = sha(bundleBytes);
      bundleBytes.fill(0); manifestBytes.fill(0);
      if (!bundleValid(bundle) || !manifestValid(manifest, bundle, bundleSha256)) return block('TRUST_UNAVAILABLE');
      const admin = record((await invokeAttempt5Double(sys.observeAdministrativeGeneration,
        Object.freeze({ generation: bundle.generation }))).value,
      ['generation', 'independentlyApproved', 'rollbackProtected']);
      if (!admin || admin.generation !== bundle.generation || admin.independentlyApproved !== true
        || admin.rollbackProtected !== true) return block('TRUST_UNAVAILABLE');
      const current = record((await invokeAttempt5Double(sys.revalidateInstallation,
        Object.freeze({ generation: bundle.generation }))).value, ['rootIdentity', 'manifestIdentity', 'generation']);
      if (!current || current.generation !== bundle.generation
        || !sameAttempt5Identity(current.rootIdentity, observed.rootAfter)
        || !sameAttempt5Identity(current.manifestIdentity, observed.manifestAfter)) return block('TRUST_UNAVAILABLE');
      return attempt5Result('TRUST_BYTES_VALIDATED_NOT_AUTHORIZED', null,
        { generation: bundle.generation, bundleSha256, keyCount: bundle.entries.length });
    },
  });
}
