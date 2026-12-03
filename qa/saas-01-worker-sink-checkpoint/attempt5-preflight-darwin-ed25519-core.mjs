// Public verification only. Protocol nominal tests use an exact frozen double;
// real verify is exercised only with independently published public vectors.
import { Buffer } from 'node:buffer';
import { createPublicKey, verify } from 'node:crypto';
import { TextDecoder, types } from 'node:util';
import { createAttempt5DarwinAuthorityBytesParser } from './attempt5-preflight-darwin-authority-bytes.mjs';
import { closedAttempt5Record, copyAttempt5Bytes, exactAttempt5Functions,
  attempt5Result } from './attempt5-preflight-darwin-file-identity.mjs';

export const ATTEMPT5_ED25519_DOMAIN = 'FOLEGO/SAAS-01/ATTEMPT-5/PREFLIGHT-AUTHORITY/v1';
export const ATTEMPT5_ENVELOPE_LIMIT = 2_048;
const KEYS = Object.freeze(['recordType', 'schemaVersion', 'algorithm', 'domain', 'keyId', 'authoritySha256', 'signatureHex']);
const HEX64 = /^[a-f0-9]{64}$/;
const SIGNATURE = /^[a-f0-9]{128}$/;
const TOKEN = /^[A-Za-z0-9._:-]{1,128}$/;

/** Canonical public SPKI only; createPublicKey is never given private formats. */
export function attempt5PublicEd25519Key(hex) {
  if (typeof hex !== 'string' || !/^302a300506032b6570032100[a-f0-9]{64}$/.test(hex)) return null;
  try {
    const der = Buffer.from(hex, 'hex');
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' });
    if (key.type !== 'public' || key.asymmetricKeyType !== 'ed25519'
      || !key.export({ format: 'der', type: 'spki' }).equals(der)) return null;
    return key;
  } catch { return null; }
}

/** Memory-only primitive seam; it confers no trust or application authorization. */
export function verifyAttempt5DarwinEd25519PublicVector(publicSpkiDerHex, messageBytes, signatureHex) {
  const message = copyAttempt5Bytes(messageBytes, 16_384);
  if (!message || typeof signatureHex !== 'string' || !SIGNATURE.test(signatureHex)) return false;
  const key = attempt5PublicEd25519Key(publicSpkiDerHex);
  if (!key) return false;
  try { return verify(null, message, key, Buffer.from(signatureHex, 'hex')) === true; }
  catch { return false; }
}

function envelope(input) {
  const bytes = copyAttempt5Bytes(input, ATTEMPT5_ENVELOPE_LIMIT);
  if (!bytes || !bytes.length || bytes[0] === 0xef || bytes.includes(0) || bytes.includes(13)
    || bytes.at(-1) !== 10 || bytes.subarray(0, -1).includes(10)) return null;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const v = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== KEYS.length
      || !Object.keys(v).every((k, i) => k === KEYS[i])
      || v.recordType !== 'ATTEMPT_5_GATE_B_DETACHED_COMMITMENT' || v.schemaVersion !== 1
      || v.algorithm !== 'Ed25519' || typeof v.domain !== 'string'
      || typeof v.keyId !== 'string' || !TOKEN.test(v.keyId)
      || typeof v.authoritySha256 !== 'string' || !HEX64.test(v.authoritySha256)
      || typeof v.signatureHex !== 'string' || !SIGNATURE.test(v.signatureHex)
      || !Buffer.from(`${JSON.stringify(v)}\n`).equals(bytes)) return null;
    return v;
  } catch { return null; }
}

function sync(fn, ...args) {
  try {
    const v = fn(...args);
    if (v && (typeof v === 'object' || typeof v === 'function')
      && types.isProxy(v)) return null;
    if (types.isPromise(v)) {
      // Discard native Promise outcomes without assimilating caller thenables.
      Promise.prototype.then.call(v, () => undefined, () => undefined);
      return null;
    }
    return v;
  } catch { return null; }
}

export function createAttempt5DarwinEd25519Core(configuration) {
  const ports = exactAttempt5Functions(configuration, ['selectTrustedKey', 'verifyPublic']);
  if (!ports) throw new TypeError('ED25519_CONFIG_INVALID');
  let attempted = false;
  return Object.freeze({
    verifyCommitment(authorityInput, envelopeInput) {
      const blocked = code => attempt5Result('BLOCKED_NOT_AUTHORIZED', code);
      if (attempted) return blocked('ALREADY_ATTEMPTED');
      attempted = true;
      // Both inputs are copied synchronously before any dependency call.
      const authorityBytes = copyAttempt5Bytes(authorityInput, 16_384);
      const envelopeBytes = copyAttempt5Bytes(envelopeInput, ATTEMPT5_ENVELOPE_LIMIT);
      if (!authorityBytes || !envelopeBytes) return blocked('ENVELOPE_INVALID');
      const parsed = createAttempt5DarwinAuthorityBytesParser().parseAuthorityBytes(authorityBytes);
      authorityBytes.fill(0);
      if (!parsed.authoritySha256) return blocked('ENVELOPE_INVALID');
      const commitment = envelope(envelopeBytes); envelopeBytes.fill(0);
      if (!commitment) return blocked('ENVELOPE_INVALID');
      if (commitment.domain !== ATTEMPT5_ED25519_DOMAIN) return blocked('DOMAIN_MISMATCH');
      if (commitment.authoritySha256 !== parsed.authoritySha256) return blocked('DIGEST_MISMATCH');
      const trusted = closedAttempt5Record(sync(ports.selectTrustedKey, commitment.keyId),
        ['installationValidated', 'keyId', 'status', 'purpose', 'publicSpkiDerHex', 'issuedNotBefore', 'issuedNotAfter']);
      if (!trusted || trusted.keyId !== commitment.keyId) return blocked('KEY_UNKNOWN');
      if (trusted.installationValidated !== true) return blocked('TRUST_UNAVAILABLE');
      if (trusted.status === 'revoked' || trusted.status === 'retired') return blocked('KEY_REVOKED');
      if (trusted.status !== 'active' || trusted.purpose !== ATTEMPT5_ED25519_DOMAIN) return blocked('TRUST_UNAVAILABLE');
      const dates = [trusted.issuedNotBefore, trusted.issuedNotAfter, parsed.authority.issuedAt];
      if (dates.some(v => typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)
        || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString() !== v)
        || trusted.issuedNotBefore > parsed.authority.issuedAt || trusted.issuedNotAfter <= parsed.authority.issuedAt) {
        return blocked('TRUST_UNAVAILABLE');
      }
      const key = attempt5PublicEd25519Key(trusted.publicSpkiDerHex);
      if (!key) return blocked('TRUST_UNAVAILABLE');
      const message = Buffer.from(`${ATTEMPT5_ED25519_DOMAIN}\0Ed25519\0${commitment.keyId}\0${commitment.authoritySha256}\n`, 'utf8');
      const signature = Buffer.from(commitment.signatureHex, 'hex');
      let verified = false;
      try { verified = sync(ports.verifyPublic, null, message, key, signature) === true; } catch { verified = false; }
      // The dependency owns only ephemeral copies; no references escape results.
      if (!verified) return blocked('SIGNATURE_INVALID');
      return attempt5Result('VERIFIED_BYTES_NOT_AUTHORIZED', null, { authoritySha256: parsed.authoritySha256 });
    },
  });
}
