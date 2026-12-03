// Disconnected canonical-byte parser. It parses data only and never authenticates
// an authority, installs trust, or projects a runner input.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { TextDecoder, types as utilTypes } from 'node:util';

export const ATTEMPT5_DARWIN_AUTHORITY_BYTES_LIMIT = 16_384;

const AUTHORITY_KEYS = Object.freeze(['recordType', 'schemaVersion', 'attemptId', 'purpose', 'status',
  'authorizationReference', 'command', 'commandSha256', 'issuedAt', 'notBefore', 'expiresAt',
  'oneShot', 'automaticRerunAllowed', 'budgetMs', 'hashes', 'host', 'scope']);
const HASH_KEYS = Object.freeze(['checkerSha256', 'enforcementSha256', 'helperSha256', 'runnerSha256',
  'parentOpsSha256', 'childOpsSha256', 'sourceSetSha256', 'reviewSetSha256', 'probePlanSha256',
  'profilePolicySha256', 'rootPolicySha256', 'sandboxExecSha256', 'nodeSha256']);
const HOST_KEYS = Object.freeze(['platform', 'arch', 'build']);
const SCOPE_KEYS = Object.freeze(['converterImportAllowed', 'runtimeAllowed', 'attemptExecutionAllowed']);
const COMMAND = 'node qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs --preflight-confinement';
const HEX = /^[a-f0-9]{64}$/;
const TOKEN = /^[A-Za-z0-9._:-]{1,128}$/;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });

function record(entries) {
  return Object.assign(Object.create(null), Object.fromEntries(entries));
}

function nullRecord(keys, source) {
  const output = Object.create(null);
  for (const key of keys) output[key] = source[key];
  return output;
}

function exactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype
    && Object.keys(value).length === keys.length
    && Object.keys(value).every((key, index) => key === keys[index]);
}

function deepFreeze(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
    if (Object.hasOwn(descriptor, 'value')) deepFreeze(descriptor.value, seen);
  }
  return Object.freeze(value);
}

function flags() {
  return [
    ['staticImplementationAuthorized', false], ['gateBRealAuthorized', false],
    ['converterPreflightAuthorized', false], ['converterGateAuthorized', false],
    ['executionAuthorized', false], ['automaticRerunAllowed', false], ['committedPass', false],
  ];
}

function result(outcome, reasonCode, authoritySha256 = null, authority = null) {
  return deepFreeze(record([
    ['recordType', 'ATTEMPT_5_DARWIN_AUTHORITY_BYTES_RESULT'], ['schemaVersion', 1],
    ['outcome', outcome], ['reasonCode', reasonCode], ['authoritySha256', authoritySha256],
    ['authority', authority], ...flags(),
  ]));
}

function canonicalAuthority(value) {
  if (!exactKeys(value, AUTHORITY_KEYS)) return null;
  if (value.recordType !== 'ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY' || value.schemaVersion !== 1
    || value.attemptId !== 'attempt-5' || value.purpose !== 'SEATBELT_CONFINEMENT_PREFLIGHT_ONLY'
    || value.status !== 'AUTHORIZED_ONE_SHOT' || !TOKEN.test(value.authorizationReference)
    || value.command !== COMMAND || !HEX.test(value.commandSha256)
    || !UTC.test(value.issuedAt) || !UTC.test(value.notBefore) || !UTC.test(value.expiresAt)
    || value.oneShot !== true || value.automaticRerunAllowed !== false
    || !Number.isSafeInteger(value.budgetMs) || value.budgetMs !== 20_000) return null;
  if (!exactKeys(value.hashes, HASH_KEYS) || HASH_KEYS.some(key => !HEX.test(value.hashes[key]))) return null;
  if (!exactKeys(value.host, HOST_KEYS) || value.host.platform !== 'darwin'
    || !/^(arm64|x64)$/.test(value.host.arch) || !TOKEN.test(value.host.build)) return null;
  if (!exactKeys(value.scope, SCOPE_KEYS)
    || SCOPE_KEYS.some(key => value.scope[key] !== false)) return null;

  const hashes = nullRecord(HASH_KEYS, value.hashes);
  const host = nullRecord(HOST_KEYS, value.host);
  const scope = nullRecord(SCOPE_KEYS, value.scope);
  const source = { ...value, hashes, host, scope };
  return nullRecord(AUTHORITY_KEYS, source);
}

function copyBytes(input) {
  try {
    if (input === null || typeof input !== 'object' || utilTypes.isProxy(input)) return null;
    if (!Buffer.isBuffer(input) && !(input instanceof Uint8Array)) return null;
    return Buffer.from(input);
  } catch {
    return null;
  }
}

function parseAuthorityBytes(input) {
  const bytes = copyBytes(input);
  if (!bytes) return result('BLOCKED_NOT_AUTHENTICATED', 'INPUT_NOT_BYTES');
  if (bytes.length === 0 || bytes.length > ATTEMPT5_DARWIN_AUTHORITY_BYTES_LIMIT) {
    return result('BLOCKED_NOT_AUTHENTICATED', 'BYTE_LENGTH_INVALID');
  }
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return result('BLOCKED_NOT_AUTHENTICATED', 'BYTE_ENCODING_INVALID');
  }
  if (bytes.includes(0) || bytes.includes(13) || bytes.at(-1) !== 10
    || bytes.subarray(0, -1).includes(10)) {
    return result('BLOCKED_NOT_AUTHENTICATED', 'BYTE_FRAMING_INVALID');
  }
  let text;
  try {
    text = decoder.decode(bytes);
  } catch {
    return result('BLOCKED_NOT_AUTHENTICATED', 'UTF8_INVALID');
  }
  let parsed;
  try {
    parsed = JSON.parse(text.slice(0, -1));
  } catch {
    return result('BLOCKED_NOT_AUTHENTICATED', 'JSON_INVALID');
  }
  const authority = canonicalAuthority(parsed);
  if (!authority) return result('BLOCKED_NOT_AUTHENTICATED', 'AUTHORITY_SCHEMA_INVALID');
  const canonical = `${JSON.stringify(authority)}\n`;
  if (!Buffer.from(canonical, 'utf8').equals(bytes)) {
    return result('BLOCKED_NOT_AUTHENTICATED', 'CANONICAL_BYTES_MISMATCH');
  }
  const authoritySha256 = createHash('sha256').update(bytes).digest('hex');
  bytes.fill(0);
  return result('CANONICAL_AUTHORITY_BYTES_PARSED_NOT_AUTHENTICATED', null,
    authoritySha256, authority);
}

export function createAttempt5DarwinAuthorityBytesParser(configuration) {
  if (configuration !== undefined) throw new TypeError('AUTHORITY_BYTES_CONFIGURATION_FORBIDDEN');
  return Object.freeze({ parseAuthorityBytes });
}
