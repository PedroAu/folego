import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
// @ts-expect-error Deliberately disconnected ESM contract has no declaration artifact.
import * as parserModule from '../qa/saas-01-worker-sink-checkpoint/attempt5-preflight-darwin-authority-bytes.mjs';

const { ATTEMPT5_DARWIN_AUTHORITY_BYTES_LIMIT, createAttempt5DarwinAuthorityBytesParser } = parserModule;
const HEX = Array.from({ length: 13 }, (_, index) => ((index % 6) + 10).toString(16).repeat(64));
const HASH_KEYS = ['checkerSha256', 'enforcementSha256', 'helperSha256', 'runnerSha256',
  'parentOpsSha256', 'childOpsSha256', 'sourceSetSha256', 'reviewSetSha256',
  'probePlanSha256', 'profilePolicySha256', 'rootPolicySha256', 'sandboxExecSha256',
  'nodeSha256'];

function authority() {
  return { recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY', schemaVersion: 1,
    attemptId: 'attempt-5', purpose: 'SEATBELT_CONFINEMENT_PREFLIGHT_ONLY',
    status: 'AUTHORIZED_ONE_SHOT', authorizationReference: 'owner-release-2026-10-25-01',
    command: 'node qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs --preflight-confinement',
    commandSha256: HEX[0], issuedAt: '2026-10-25T12:00:00.000Z',
    notBefore: '2026-10-25T12:00:00.000Z', expiresAt: '2026-10-25T13:00:00.000Z',
    oneShot: true, automaticRerunAllowed: false, budgetMs: 20_000,
    hashes: Object.fromEntries(HASH_KEYS.map((key, index) => [key, HEX[index]])),
    host: { platform: 'darwin', arch: 'arm64', build: '25G83' },
    scope: { converterImportAllowed: false, runtimeAllowed: false, attemptExecutionAllowed: false } };
}

const bytes = (value: unknown = authority()) => Buffer.from(`${JSON.stringify(value)}\n`, 'utf8');

function assertNullFrozen(value: unknown, seen = new Set<unknown>()): void {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  assert.equal(Object.getPrototypeOf(value), null);
  assert.equal(Object.isFrozen(value), true);
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
    assert.equal(Object.hasOwn(descriptor, 'value'), true);
    if (Object.hasOwn(descriptor, 'value')) assertNullFrozen(descriptor.value, seen);
  }
}

test('RED-B-AUTHORITY-BYTES: import/factory are inert and canonical bytes parse without authenticating', () => {
  const parser = createAttempt5DarwinAuthorityBytesParser();
  assert.equal(ATTEMPT5_DARWIN_AUTHORITY_BYTES_LIMIT, 16_384);
  assert.deepEqual(Reflect.ownKeys(parser), ['parseAuthorityBytes']);
  const input = bytes();
  const result = parser.parseAuthorityBytes(input) as Record<string, unknown>;
  assert.equal(result.outcome, 'CANONICAL_AUTHORITY_BYTES_PARSED_NOT_AUTHENTICATED');
  assert.equal(result.reasonCode, null);
  assert.equal(result.authoritySha256, createHash('sha256').update(input).digest('hex'));
  assertNullFrozen(result);
  assert.equal(JSON.stringify(result).includes('AUTHORIZED_ONE_SHOT'), true);
  for (const flag of ['staticImplementationAuthorized', 'gateBRealAuthorized',
    'converterPreflightAuthorized', 'converterGateAuthorized', 'executionAuthorized',
    'automaticRerunAllowed', 'committedPass']) assert.equal(result[flag], false, flag);
  for (const forbidden of ['verify', 'install', 'sign', 'buildAuthority', 'default']) {
    assert.equal(forbidden in parserModule, false, forbidden);
  }
});

test('canonical parser rejects alternate bytes, duplicate/order drift, invalid UTF-8 and oversize', () => {
  const parser = createAttempt5DarwinAuthorityBytesParser();
  const canonical = bytes();
  const text = canonical.toString('utf8');
  const reordered = { ...authority(), recordType: undefined } as Record<string, unknown>;
  delete reordered.recordType;
  reordered.recordType = 'ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY';
  const duplicate = text.replace('{', '{"recordType":"ATTEMPT_5_CONVERTER_PREFLIGHT_AUTHORITY",');
  const cases = [Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), canonical]),
    Buffer.from(text.replace('\n', '\r\n')), Buffer.from(` ${text}`), Buffer.from(duplicate),
    bytes(reordered), Buffer.concat([canonical, Buffer.from('x')]), Buffer.from([0xc3, 0x28]),
    Buffer.alloc(ATTEMPT5_DARWIN_AUTHORITY_BYTES_LIMIT + 1, 0x61)];
  for (const input of cases) {
    const result = parser.parseAuthorityBytes(input) as Record<string, unknown>;
    assert.equal(result.outcome, 'BLOCKED_NOT_AUTHENTICATED');
    assert.equal(typeof result.reasonCode, 'string');
    assert.equal(result.authoritySha256, null);
    assert.equal(result.authority, null);
    assert.equal(JSON.stringify(result).includes('owner-release-2026-10-25-01'), false);
  }
});

test('hostile non-byte inputs fail closed without getters, proxy traps, symbols or thenables', () => {
  const parser = createAttempt5DarwinAuthorityBytesParser();
  let reads = 0;
  const getter = Object.freeze(Object.defineProperty({}, 'byteLength', { enumerable: true,
    get: () => { reads++; throw Error('/raw/path'); } }));
  const proxy = new Proxy({}, { get: () => { reads++; throw Error('/raw/proxy'); },
    getPrototypeOf: () => { reads++; throw Error('/raw/proto'); } });
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  Object.freeze(cycle);
  const inputs = [getter, proxy, Object.freeze({ [Symbol('x')]: true }),
    Object.freeze({ toJSON: () => { reads++; return []; } }),
    Object.freeze({ then: () => { reads++; return null; } }), cycle];
  for (const input of inputs) {
    const result = parser.parseAuthorityBytes(input) as Record<string, unknown>;
    assert.equal(result.outcome, 'BLOCKED_NOT_AUTHENTICATED');
  }
  assert.equal(reads, 0);
});
