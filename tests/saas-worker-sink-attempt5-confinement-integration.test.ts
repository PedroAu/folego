import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
// @ts-expect-error Pure ESM checkpoint contracts deliberately have no declaration artifacts.
import { cliMain } from '../qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs';
// @ts-expect-error Pure ESM checkpoint contracts deliberately have no declaration artifacts.
import { createAttempt5ConverterEnforcement } from '../qa/saas-01-worker-sink-checkpoint/attempt5-converter-enforcement.mjs';

const HEX_A = 'a'.repeat(64), HEX_B = 'b'.repeat(64), HEX_C = 'c'.repeat(64);
const HEX_D = 'd'.repeat(64), HEX_E = 'e'.repeat(64), HEX_F = 'f'.repeat(64);
const RESULT_KEYS = ['recordType', 'schemaVersion', 'attemptId', 'status', 'result', 'code', 'reason',
  'staticMatch', 'committedPass', 'converterImportAllowed', 'executionEligible', 'runnable', 'verified',
  'converterPreflightAuthorized', 'converterGateAuthorized', 'executionAuthorized'];
type InventoryRecord = { kind: string; role: string; path: string; realpath: string; bytes: number;
  fileType: 'regular'; symlink: false; dev: number; ino: number; mode: number; ownerUid: number;
  sha256: string; packageName: string; packageVersion: string; closureId: string; provenanceSha256: string };
type HostFixture = { node: { realpath: string; sha256: string }; sandboxExec: { sha256: string } };
type RootFixture = { canonicalTempRoot: string; profileCurrent: { sha256: string } };
type InputsFixture = { exactReadFiles: InventoryRecord[]; traversalPaths: string[];
  adapterSha256: string; checkerSha256: string; helperSha256: string };

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const bytewise = (left: string, right: string) => Buffer.compare(Buffer.from(left), Buffer.from(right));
const regularIdentity = (ino: number, ownerUid = 501, mode = 0o644, dev = 7) => ({
  fileType: 'regular' as const, symlink: false as const, dev, ino, mode, ownerUid,
});

function closeInventory(entries: InventoryRecord[]): InventoryRecord[] {
  const groups = new Map<string, InventoryRecord[]>();
  for (const item of entries) {
    const key = `${item.kind}|${item.packageName}|${item.packageVersion}|${item.closureId}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return entries.map(item => {
    const group = groups.get(`${item.kind}|${item.packageName}|${item.packageVersion}|${item.closureId}`)!;
    const material = group.map(entry => ({ kind: entry.kind, role: entry.role, path: entry.path,
      realpath: entry.realpath, fileType: entry.fileType, symlink: entry.symlink, dev: entry.dev,
      ino: entry.ino, mode: entry.mode, ownerUid: entry.ownerUid, bytes: entry.bytes,
      sha256: entry.sha256, packageName: entry.packageName,
      packageVersion: entry.packageVersion, closureId: entry.closureId }));
    return { ...item, provenanceSha256: sha256(JSON.stringify(material)) };
  }).sort((left, right) => bytewise(left.path, right.path));
}

function authorityRow(item: InventoryRecord) {
  return { kind: item.kind, role: item.role, path: item.path, realpath: item.realpath,
    fileType: item.fileType, symlink: item.symlink, dev: item.dev, ino: item.ino, mode: item.mode,
    ownerUid: item.ownerUid, bytes: item.bytes, sha256: item.sha256, packageName: item.packageName,
    packageVersion: item.packageVersion, closureId: item.closureId,
    provenanceSha256: item.provenanceSha256 };
}

function trustedAuthority(host: HostFixture, root: RootFixture, inputs: InputsFixture) {
  const rows = inputs.exactReadFiles.map(authorityRow);
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = `${row.kind}|${row.packageName}|${row.packageVersion}|${row.closureId}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const closures = Object.freeze([...groups.entries()].sort(([left], [right]) => bytewise(left, right))
    .map(([, group]) => Object.freeze({ kind: group[0]!.kind, packageName: group[0]!.packageName,
      packageVersion: group[0]!.packageVersion, closureId: group[0]!.closureId, count: group.length,
      digest: sha256(JSON.stringify(group)) })));
  return Object.freeze({ recordType: 'ATTEMPT_5_TRUSTED_INVENTORY_AUTHORITY', schemaVersion: 1,
    command: 'VERIFY_FROZEN_SOURCE_SET', authorityValidated: true,
    authorizationReference: 'synthetic-test-fixture-not-execution-authority',
    sourceSetSha256: sha256(JSON.stringify(rows)), count: rows.length, closures,
    expectedPathsSha256: sha256(JSON.stringify(rows.map(row => row.path))),
    adapterSha256: inputs.adapterSha256, checkerSha256: inputs.checkerSha256,
    helperSha256: inputs.helperSha256, profileSha256: root.profileCurrent.sha256,
    nodeSha256: host.node.sha256, sandboxExecSha256: host.sandboxExec.sha256 });
}

function profileContents(host: HostFixture, root: RootFixture, inputs: InputsFixture) {
  const lines = ['(version 1)', '(deny default)', '(deny network*)', '(deny process-fork)',
    '(deny process-exec)', `(allow process-exec (literal "${host.node.realpath}"))`];
  for (const path of [...inputs.traversalPaths].sort(bytewise)) lines.push(`(allow file-read-metadata (literal "${path}"))`);
  for (const item of [...inputs.exactReadFiles].sort((left, right) => bytewise(left.path, right.path))) {
    lines.push(`(allow file-read* (literal "${item.path}"))`);
  }
  lines.push(`(allow file-write* (subpath "${root.canonicalTempRoot}"))`);
  return `${lines.join('\n')}\n`;
}

function validFacts() {
  const workspaceRealpath = '/Users/example/project', homeRealpath = '/Users/example';
  const canonicalTempRoot = '/private/tmp/folego-attempt5-manifest-ABC123';
  const host = {
    recordType: 'ATTEMPT_5_CLOSED_HOST_FACTS', schemaVersion: 1, platform: 'darwin', arch: 'arm64',
    build: '25G83', uid: 501, homeRealpath, workspaceRealpath,
    checkpointRealpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint`,
    evidenceRealpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/evidence`,
    sandboxExec: { path: '/usr/bin/sandbox-exec', realpath: '/usr/bin/sandbox-exec', sha256: HEX_A,
      ownerUid: 0, mode: 0o755, regularFile: true, executable: true, symlink: false, dev: 1, ino: 101, bytes: 900 },
    node: { path: '/opt/node/bin/node', realpath: '/opt/node/bin/node', sha256: HEX_B,
      ownerUid: 501, mode: 0o755, regularFile: true, executable: true, symlink: false, dev: 1, ino: 202, bytes: 800 },
  };
  const rootIdentity = { realpath: canonicalTempRoot, ownerUid: 501, mode: 0o700,
    directory: true, symlink: false, dev: 9, ino: 303 };
  const root = {
    recordType: 'ATTEMPT_5_OWNED_ROOT_FACTS', schemaVersion: 1, trustedTempAncestor: '/private/tmp',
    canonicalTempRoot,
    ancestorInitial: { realpath: '/private/tmp', ownerUid: 0, mode: 0o1777, directory: true,
      symlink: false, dev: 9, ino: 302 },
    ancestorCurrent: { realpath: '/private/tmp', ownerUid: 0, mode: 0o1777, directory: true,
      symlink: false, dev: 9, ino: 302 },
    initial: { ...rootIdentity }, current: { ...rootIdentity },
    runtimeTmp: { realpath: `${canonicalTempRoot}/runtime-tmp`, ownerUid: 501, mode: 0o700,
      directory: true, symlink: false, dev: 9, ino: 304 },
    profile: { realpath: `${canonicalTempRoot}/seatbelt.sb`, ownerUid: 501, mode: 0o600,
      regularFile: true, symlink: false, dev: 9, ino: 305, contents: '', bytes: 0, sha256: sha256('') },
    profileCurrent: { realpath: `${canonicalTempRoot}/seatbelt.sb`, ownerUid: 501, mode: 0o600,
      regularFile: true, symlink: false, dev: 9, ino: 305, contents: '', bytes: 0, sha256: sha256('') },
  };
  let inputs = {
    recordType: 'ATTEMPT_5_CLOSED_INPUT_FACTS', schemaVersion: 1,
    adapterRealpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/attempt5-converter-enforcement.mjs`,
    adapterSha256: HEX_C, adapterBytes: 700,
    checkerRealpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs`,
    checkerSha256: HEX_D, checkerBytes: 600,
    helperRealpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/attempt5-converter-probe.mjs`,
    helperSha256: HEX_E, helperBytes: 500, inputSetSha256: HEX_F, sourceAllowlistSha256: HEX_A,
    exactReadFiles: closeInventory([
      { kind: 'REQUIRED', role: 'ADAPTER', path: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/attempt5-converter-enforcement.mjs`, realpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/attempt5-converter-enforcement.mjs`, ...regularIdentity(701), bytes: 700, sha256: HEX_C, packageName: 'folego-static', packageVersion: 'frozen-v1', closureId: 'required-adapter', provenanceSha256: HEX_A },
      { kind: 'REQUIRED', role: 'CHECKER', path: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs`, realpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs`, ...regularIdentity(702), bytes: 600, sha256: HEX_D, packageName: 'folego-static', packageVersion: 'frozen-v1', closureId: 'required-checker', provenanceSha256: HEX_A },
      { kind: 'REQUIRED', role: 'HELPER', path: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/attempt5-converter-probe.mjs`, realpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/attempt5-converter-probe.mjs`, ...regularIdentity(703), bytes: 500, sha256: HEX_E, packageName: 'folego-static', packageVersion: 'frozen-v1', closureId: 'required-helper', provenanceSha256: HEX_A },
      { kind: 'REQUIRED', role: 'NODE', path: '/opt/node/bin/node', realpath: '/opt/node/bin/node', ...regularIdentity(202, 501, 0o755, 1), bytes: 800, sha256: HEX_B, packageName: 'darwin-host', packageVersion: 'frozen-v1', closureId: 'required-node', provenanceSha256: HEX_A },
      { kind: 'REQUIRED', role: 'PROFILE', path: `${canonicalTempRoot}/seatbelt.sb`, realpath: `${canonicalTempRoot}/seatbelt.sb`, ...regularIdentity(305, 501, 0o600, 9), bytes: 1, sha256: HEX_F, packageName: 'folego-static', packageVersion: 'frozen-v1', closureId: 'required-profile', provenanceSha256: HEX_A },
      { kind: 'REQUIRED', role: 'SANDBOX_EXEC', path: '/usr/bin/sandbox-exec', realpath: '/usr/bin/sandbox-exec', ...regularIdentity(101, 0, 0o755, 1), bytes: 900, sha256: HEX_A, packageName: 'darwin-host', packageVersion: 'frozen-v1', closureId: 'required-sandbox_exec', provenanceSha256: HEX_A },
    ]),
    traversalPaths: ['/Users', homeRealpath, workspaceRealpath, `${workspaceRealpath}/qa`,
      `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint`],
  };
  const contents = profileContents(host, root, inputs);
  root.profile = { ...root.profile, contents, bytes: Buffer.byteLength(contents), sha256: sha256(contents) };
  root.profileCurrent = { ...root.profile };
  inputs.exactReadFiles = closeInventory(inputs.exactReadFiles.map((item: InventoryRecord) => item.role === 'PROFILE'
    ? { ...item, bytes: root.profile.bytes, sha256: root.profile.sha256 } : item));
  let trustedInventoryAuthority = trustedAuthority(host, root, inputs);
  const adapter = createAttempt5ConverterEnforcement({ sha256 });
  const digests = adapter.deriveInputDigests({ host, root, inputs, trustedInventoryAuthority });
  inputs = { ...inputs, ...digests };
  trustedInventoryAuthority = trustedAuthority(host, root, inputs);
  return Object.freeze({ host, root, inputs, trustedInventoryAuthority });
}

const receipt = Object.freeze({
  recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_STATIC_RECEIPT', schemaVersion: 1,
  attemptId: 'attempt-5', mode: 'PREPARATION_ONLY', converterPreflightAuthorized: false,
  converterGateAuthorized: false, executionAuthorized: false,
});

function adapters(context = validFacts(), hash = sha256) {
  return Object.freeze({ context, sha256: hash, receipt });
}

function assertBlocked(value: unknown, code: string, staticMatch = false) {
  assert.ok(value && typeof value === 'object');
  const descriptors = Object.getOwnPropertyDescriptors(value);
  assert.deepEqual(Reflect.ownKeys(descriptors), RESULT_KEYS);
  assert.equal(Object.values(descriptors).every(descriptor => Object.hasOwn(descriptor, 'value')), true);
  assert.equal(Object.isFrozen(value), true);
  const record = value as Record<string, unknown>;
  assert.equal(record.code, code);
  assert.equal(record.staticMatch, staticMatch);
  for (const key of ['committedPass', 'converterImportAllowed', 'executionEligible', 'runnable', 'verified',
    'converterPreflightAuthorized', 'converterGateAuthorized', 'executionAuthorized']) {
    assert.equal(record[key], false);
  }
}

test('only exact preflight args reach the internal module; real factory and sha build a static match', async () => {
  const result = await cliMain(['--preflight-confinement'], adapters());
  assertBlocked(result, 'STATIC_CONFINEMENT_MATCH_NOT_AUTHORIZED', true);
  for (const args of [[], ['--preflight-confinement', '--extra'], ['--wrong-branch'],
    ['--run-authorized-conversion']]) {
    await assert.rejects(cliMain(args, adapters()), /SINK_MANIFEST_ISOLATION_UNVERIFIED/);
  }
});

test('production adapters accept only context/sha256/receipt; loader or factory overrides block before hashing', async () => {
  let hashCalls = 0;
  const countingSha = (value: string) => { hashCalls++; return sha256(value); };
  const base = adapters(validFacts(), countingSha);
  const invalid = [
    Object.freeze({ ...base, moduleLoader: async () => ({}) }),
    Object.freeze({ ...base, loadConfinement: async () => ({}) }),
    Object.freeze({ ...base, factory: () => ({}) }),
    Object.freeze({ ...base, createAttempt5ConverterEnforcement: () => ({}) }),
  ];
  for (const candidate of invalid) {
    assertBlocked(await cliMain(['--preflight-confinement'], candidate), 'PREFLIGHT_INPUT_SCHEMA_INVALID');
  }
  assert.equal(hashCalls, 0);
});

test('nested host extra is rejected by the real adapter and never promotes staticMatch', async () => {
  const base = validFacts();
  const context = Object.freeze({ ...base, host: { ...base.host, extra: 'unexpected' } });
  assertBlocked(await cliMain(['--preflight-confinement'], adapters(context)),
    'CONFINEMENT_PLAN_BUILD_FAILED');
});

test('real validatePlan rejects nested plan.env extra and production contract cannot inject that plan', async () => {
  const facts = validFacts();
  const adapter = createAttempt5ConverterEnforcement({ sha256 });
  const plan = adapter.buildPlan(facts);
  const planWithEnvExtra = Object.freeze({ ...plan,
    env: Object.freeze({ ...plan.env, extra: 'unexpected' }) });
  assert.equal(adapter.validatePlan(planWithEnvExtra, facts), false);
  const injected = Object.freeze({ ...adapters(facts), plan: planWithEnvExtra });
  assertBlocked(await cliMain(['--preflight-confinement'], injected), 'PREFLIGHT_INPUT_SCHEMA_INVALID');
});

test('real build and validate throws/rejects are sanitized without raw error details', async () => {
  const facts = validFacts();
  const raw = 'SYNTHETIC_PRIVATE_DETAIL';
  assertBlocked(await cliMain(['--preflight-confinement'], adapters(facts, () => HEX_A)),
    'CONFINEMENT_PLAN_BUILD_FAILED');
  assertBlocked(await cliMain(['--preflight-confinement'], adapters(facts, () => { throw Error(raw); })),
    'CONFINEMENT_PLAN_BUILD_FAILED');
  let buildCalls = 0;
  createAttempt5ConverterEnforcement({ sha256: (value: string) => { buildCalls++; return sha256(value); } })
    .buildPlan(facts);
  let calls = 0;
  const failDuringValidation = (value: string) => {
    if (++calls > buildCalls) throw Error(raw);
    return sha256(value);
  };
  const result = await cliMain(['--preflight-confinement'], adapters(facts, failDuringValidation));
  assertBlocked(result, 'CONFINEMENT_PLAN_VALIDATION_FAILED');
  assert.equal(JSON.stringify(result).includes(raw), false);
});

test('missing or malformed top-level context/sha/receipt resolves closed false records before import', async () => {
  for (const candidate of [undefined, {}, { context: validFacts(), receipt },
    { context: validFacts(), sha256 }, { sha256, receipt },
    Object.freeze({ context: validFacts(), sha256: 'not-a-function', receipt }),
    Object.freeze({ context: validFacts(), sha256, receipt: { ...receipt, executionAuthorized: true } })]) {
    assertBlocked(await cliMain(['--preflight-confinement'], candidate), 'PREFLIGHT_INPUT_SCHEMA_INVALID');
  }
});
