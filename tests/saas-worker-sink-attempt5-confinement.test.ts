import assert from 'node:assert/strict';
import test from 'node:test';
// @ts-expect-error Pure ESM contract deliberately has no declaration artifact.
import { ATTEMPT5_AUTHORIZATION_STAGES, ATTEMPT5_CONVERTER_LIMITS, createAttempt5ConverterEnforcement } from '../qa/saas-01-worker-sink-checkpoint/attempt5-converter-enforcement.mjs';

const HEX_A = 'a'.repeat(64);
const HEX_B = 'b'.repeat(64);
const HEX_C = 'c'.repeat(64);
const HEX_D = 'd'.repeat(64);
const HEX_E = 'e'.repeat(64);
const HEX_F = 'f'.repeat(64);
type ProfileHost = { node: { realpath: string } };
type ProfileRoot = { canonicalTempRoot: string };
type ProfileInputs = { traversalPaths: string[]; exactReadFiles: Array<{ path: string }>;
  systemReadSubpaths?: string[] };
type ReportVariant = { id: string; input: string; manifest: string; count: number; checks: boolean[] };
type VariantMaterial = { id: string; inputBytes: string; manifestBytes: string; count: number; checks: boolean[] };
type InventoryRecord = { kind: string; role: string; path: string; realpath: string; bytes: number;
  fileType: 'regular'; symlink: false; dev: number; ino: number; mode: number; ownerUid: number;
  sha256: string; packageName: string; packageVersion: string; closureId: string; provenanceSha256: string };

function fakeSha256(value: string): string {
  let total = 2_166_136_261;
  for (const character of value) total = Math.imul(total ^ character.codePointAt(0)!, 16_777_619) >>> 0;
  return total.toString(16).padStart(8, '0').repeat(8);
}

function profileContents(host: ProfileHost, root: ProfileRoot, inputs: ProfileInputs): string {
  const lines = ['(version 1)', '(deny default)', '(deny network*)', '(deny process-fork)',
    '(deny process-exec)', `(allow process-exec (literal "${host.node.realpath}"))`];
  for (const path of [...inputs.traversalPaths].sort(bytewise)) lines.push(`(allow file-read-metadata (literal "${path}"))`);
  for (const item of [...inputs.exactReadFiles].sort((left, right) => bytewise(left.path, right.path))) {
    lines.push(`(allow file-read* (literal "${item.path}"))`);
  }
  for (const path of [...(inputs.systemReadSubpaths ?? [])].sort()) lines.push(`(allow file-read* (subpath "${path}"))`);
  lines.push(`(allow file-write* (subpath "${root.canonicalTempRoot}"))`);
  return `${lines.join('\n')}\n`;
}

function bytewise(left: string, right: string): number {
  const a = new TextEncoder().encode(left), b = new TextEncoder().encode(right);
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    if (a[index] !== b[index]) return a[index]! - b[index]!;
  }
  return a.length - b.length;
}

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
    return { ...item, provenanceSha256: fakeSha256(JSON.stringify(material)) };
  }).sort((left, right) => bytewise(left.path, right.path));
}

function authorityRow(item: InventoryRecord) {
  return { kind: item.kind, role: item.role, path: item.path, realpath: item.realpath,
    fileType: item.fileType, symlink: item.symlink, dev: item.dev, ino: item.ino, mode: item.mode,
    ownerUid: item.ownerUid, bytes: item.bytes, sha256: item.sha256, packageName: item.packageName,
    packageVersion: item.packageVersion, closureId: item.closureId,
    provenanceSha256: item.provenanceSha256 };
}

function manualTrustedAuthority(host: { node: { sha256: string }; sandboxExec: { sha256: string } },
  root: { profileCurrent: { sha256: string } }, inputs: { adapterSha256: string; checkerSha256: string;
    helperSha256: string; exactReadFiles: InventoryRecord[] }, authorityValidated = true,
  command = 'VERIFY_FROZEN_SOURCE_SET') {
  const rows = inputs.exactReadFiles.map(authorityRow);
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = `${row.kind}|${row.packageName}|${row.packageVersion}|${row.closureId}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const closures = Object.freeze([...groups.entries()].sort(([left], [right]) => bytewise(left, right))
    .map(([, group]) => Object.freeze({ kind: group[0]!.kind, packageName: group[0]!.packageName,
      packageVersion: group[0]!.packageVersion, closureId: group[0]!.closureId, count: group.length,
      digest: fakeSha256(JSON.stringify(group)) })));
  return Object.freeze({ recordType: 'ATTEMPT_5_TRUSTED_INVENTORY_AUTHORITY', schemaVersion: 1,
    command, authorityValidated, authorizationReference: 'synthetic-test-fixture-not-execution-authority',
    sourceSetSha256: fakeSha256(JSON.stringify(rows)), count: rows.length, closures,
    expectedPathsSha256: fakeSha256(JSON.stringify(rows.map(row => row.path))),
    adapterSha256: inputs.adapterSha256, checkerSha256: inputs.checkerSha256,
    helperSha256: inputs.helperSha256, profileSha256: root.profileCurrent.sha256,
    nodeSha256: host.node.sha256, sandboxExecSha256: host.sandboxExec.sha256 });
}

function fixtures() {
  const workspaceRealpath = '/Users/example/project';
  const homeRealpath = '/Users/example';
  const canonicalTempRoot = '/private/tmp/folego-attempt5-manifest-ABC123';
  const host = {
    recordType: 'ATTEMPT_5_CLOSED_HOST_FACTS',
    schemaVersion: 1,
    platform: 'darwin',
    arch: 'arm64',
    build: '25G83',
    uid: 501,
    homeRealpath,
    workspaceRealpath,
    checkpointRealpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint`,
    evidenceRealpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/evidence`,
    sandboxExec: {
      path: '/usr/bin/sandbox-exec', realpath: '/usr/bin/sandbox-exec', sha256: HEX_A,
      ownerUid: 0, mode: 0o755, regularFile: true, executable: true, symlink: false, dev: 1, ino: 101,
      bytes: 900,
    },
    node: {
      path: '/opt/node/bin/node', realpath: '/opt/node/bin/node', sha256: HEX_B,
      ownerUid: 501, mode: 0o755, regularFile: true, executable: true, symlink: false, dev: 1, ino: 202,
      bytes: 800,
    },
  };
  const rootIdentity = {
    realpath: canonicalTempRoot, ownerUid: 501, mode: 0o700, directory: true,
    symlink: false, dev: 9, ino: 303,
  };
  const root = {
    recordType: 'ATTEMPT_5_OWNED_ROOT_FACTS',
    schemaVersion: 1,
    trustedTempAncestor: '/private/tmp',
    canonicalTempRoot,
    ancestorInitial: { realpath: '/private/tmp', ownerUid: 0, mode: 0o1777, directory: true,
      symlink: false, dev: 9, ino: 302 },
    ancestorCurrent: { realpath: '/private/tmp', ownerUid: 0, mode: 0o1777, directory: true,
      symlink: false, dev: 9, ino: 302 },
    initial: { ...rootIdentity },
    current: { ...rootIdentity },
    runtimeTmp: {
      realpath: `${canonicalTempRoot}/runtime-tmp`, ownerUid: 501, mode: 0o700,
      directory: true, symlink: false, dev: 9, ino: 304,
    },
    profile: {
      realpath: `${canonicalTempRoot}/seatbelt.sb`, ownerUid: 501, mode: 0o600,
      regularFile: true, symlink: false, dev: 9, ino: 305, contents: '', bytes: 0,
      sha256: fakeSha256(''),
    },
    profileCurrent: {
      realpath: `${canonicalTempRoot}/seatbelt.sb`, ownerUid: 501, mode: 0o600,
      regularFile: true, symlink: false, dev: 9, ino: 305, contents: '', bytes: 0,
      sha256: fakeSha256(''),
    },
  };
  const inputs = {
    recordType: 'ATTEMPT_5_CLOSED_INPUT_FACTS',
    schemaVersion: 1,
    adapterRealpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/attempt5-converter-enforcement.mjs`,
    adapterSha256: HEX_C,
    adapterBytes: 700,
    checkerRealpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs`,
    checkerSha256: HEX_D,
    checkerBytes: 600,
    helperRealpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/attempt5-converter-probe.mjs`,
    helperSha256: HEX_E,
    helperBytes: 500,
    inputSetSha256: HEX_F,
    sourceAllowlistSha256: HEX_A,
    exactReadFiles: closeInventory([
      { kind: 'REQUIRED', role: 'ADAPTER', path: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/attempt5-converter-enforcement.mjs`, realpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/attempt5-converter-enforcement.mjs`, ...regularIdentity(701), bytes: 700, sha256: HEX_C, packageName: 'folego-static', packageVersion: 'frozen-v1', closureId: 'required-adapter', provenanceSha256: HEX_A },
      { kind: 'REQUIRED', role: 'CHECKER', path: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs`, realpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/check-attempt-5-manifest.mjs`, ...regularIdentity(702), bytes: 600, sha256: HEX_D, packageName: 'folego-static', packageVersion: 'frozen-v1', closureId: 'required-checker', provenanceSha256: HEX_A },
      { kind: 'REQUIRED', role: 'HELPER', path: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/attempt5-converter-probe.mjs`, realpath: `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint/attempt5-converter-probe.mjs`, ...regularIdentity(703), bytes: 500, sha256: HEX_E, packageName: 'folego-static', packageVersion: 'frozen-v1', closureId: 'required-helper', provenanceSha256: HEX_A },
      { kind: 'REQUIRED', role: 'NODE', path: '/opt/node/bin/node', realpath: '/opt/node/bin/node', ...regularIdentity(202, 501, 0o755, 1), bytes: 800, sha256: HEX_B, packageName: 'darwin-host', packageVersion: 'frozen-v1', closureId: 'required-node', provenanceSha256: HEX_A },
      { kind: 'REQUIRED', role: 'PROFILE', path: `${canonicalTempRoot}/seatbelt.sb`, realpath: `${canonicalTempRoot}/seatbelt.sb`, ...regularIdentity(305, 501, 0o600, 9), bytes: 1, sha256: HEX_F, packageName: 'folego-static', packageVersion: 'frozen-v1', closureId: 'required-profile', provenanceSha256: HEX_A },
      { kind: 'REQUIRED', role: 'SANDBOX_EXEC', path: '/usr/bin/sandbox-exec', realpath: '/usr/bin/sandbox-exec', ...regularIdentity(101, 0, 0o755, 1), bytes: 900, sha256: HEX_A, packageName: 'darwin-host', packageVersion: 'frozen-v1', closureId: 'required-sandbox_exec', provenanceSha256: HEX_A },
    ]),
    traversalPaths: ['/Users', homeRealpath, workspaceRealpath, `${workspaceRealpath}/qa`, `${workspaceRealpath}/qa/saas-01-worker-sink-checkpoint`],
  };
  const contents = profileContents(host, root, inputs);
  root.profile = { ...root.profile, contents, bytes: new TextEncoder().encode(contents).byteLength,
    sha256: fakeSha256(contents) };
  root.profileCurrent = { ...root.profile };
  inputs.exactReadFiles = closeInventory(inputs.exactReadFiles.map(item => item.role === 'PROFILE'
    ? { ...item, bytes: root.profile.bytes, sha256: root.profile.sha256 } : item));
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const trustedInventoryAuthority = manualTrustedAuthority(host, root, inputs);
  const digests = adapter.deriveInputDigests({ host, root, inputs, trustedInventoryAuthority });
  inputs.inputSetSha256 = digests.inputSetSha256;
  inputs.sourceAllowlistSha256 = digests.sourceAllowlistSha256;
  return { host, root, inputs, trustedInventoryAuthority };
}

function capabilityProof(plan: ReturnType<ReturnType<typeof createAttempt5ConverterEnforcement>['buildPlan']>) {
  const observations = {
    readAllowed: 'ALLOWED', writeInsideAllowed: 'ALLOWED', fd3RoundTrip: 'ALLOWED',
    readOutsideDenied: 'DENIED', writeOutsideDenied: 'DENIED', networkDenied: 'DENIED',
    listenerDenied: 'DENIED', dnsDenied: 'DENIED', subprocessDenied: 'DENIED',
    shellDenied: 'DENIED', secondNodeDenied: 'DENIED',
  } as const;
  return {
    recordType: 'ATTEMPT_5_HOST_CAPABILITY_PROOF', schemaVersion: 1, attemptId: 'attempt-5', status: 'PASS',
    identities: {
      hostBuild: plan.hostBuild, sandboxExecSha256: plan.sandboxExecSha256, nodeSha256: plan.nodeSha256,
      adapterSha256: plan.adapterSha256, checkerSha256: plan.checkerSha256, helperSha256: plan.helperSha256,
      profileSha256: plan.profileSha256, inputSetSha256: plan.inputSetSha256,
      sourceAllowlistSha256: plan.sourceAllowlistSha256,
      inventoryAuthoritySha256: plan.inventoryAuthoritySha256,
    },
    probes: Object.fromEntries(Object.entries(observations).map(([id, observation]) => [id, {
      id, observation, enforcement: 'HOST_OBSERVED', profileSha256: plan.profileSha256,
      sandboxExecSha256: HEX_A, completed: true, timedOut: false, classified: true,
    }])),
  };
}

function converterScenario() {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const facts = fixtures();
  const plan = adapter.buildPlan(facts);
  const materials = ['normal', 'rate-limited', 'storage-disabled'].map((id, index) => ({
    id, inputBytes: `input-${index}`, manifestBytes: `manifest-${index}`, count: 3,
    checks: Array.from({ length: 9 }, () => true),
  }));
  const expectedReport = adapter.buildReportExpectation({ plan, sourceFreezeSha256: HEX_F, variants: materials });
  const report = {
    v: 5, attemptId: 'attempt-5', status: 'CONVERTED', workerName: 'qa-worker-sink',
    mainModule: 'qa-sink-entry.mjs', provenance: expectedReport.provenance,
    variants: expectedReport.variants, hash: expectedReport.aggregateSha256,
  };
  return { adapter, facts, plan, expectedReport, report };
}

function lifecycleReceipt(report = converterScenario().report) {
  const stdoutBytes = new TextEncoder().encode(`${JSON.stringify(report)}\n`).byteLength;
  return {
    recordType: 'ATTEMPT_5_CONVERTER_LIFECYCLE_RECEIPT', schemaVersion: 1,
    process: {
      spawnCount: 1, pid: 4001, pgid: 4001, expectedPgid: 4001, sameOwnedPgid: true,
      naturalStopped: true, quiescent: true, exitCode: 0, signal: null,
      termRequested: false, termSent: false, killRequested: false, killSent: false,
      groupStoppedObserved: true,
    },
    descriptors: {
      stdin: 'IGNORE', stdout: 'PIPE_CLOSED', stderr: 'PIPE_CLOSED', fd3: 'PIPE_CLOSED',
      fd4PlusClosed: true, handshakeConfirmed: true,
    },
    output: {
      stdoutBytes, stdoutChunks: 4, stderrBytes: 0, stderrChunks: 0,
      exactSingleJsonLine: true, overflow: false, stdoutEnded: true, stdoutClosed: true,
      stderrEnded: true, stderrClosed: true,
    },
    deadline: {
      monotonic: true, totalBudgetMs: 20_000, childBudgetMs: 17_000, finalizationReserveMs: 3_000,
      handshakeMaximumMs: 5_000, termGraceMs: 500, childElapsedMs: 12_000,
      totalElapsedMs: 14_000, handshakeElapsedMs: 5_000, handshakeCutoffRemainingMs: 5_000,
      stopElapsedMs: 0, cleanupElapsedMs: 1_000, finalizationElapsedMs: 2_000,
      childDeadlineExceeded: false, stopDeadlineExceeded: false, cleanupDeadlineExceeded: false,
      deadlineExceeded: false,
    },
    cleanup: {
      status: 'REMOVED_CONFIRMED', identityRevalidated: true, ancestryRevalidated: true,
      deviceAndInodeRevalidated: true, groupStoppedBeforeRemoval: true,
      streamsClosedBeforeRemoval: true, forceUsed: false, tempRootRemoved: true,
      enoentConfirmed: true, parentFsync: 'SUPPORTED_AND_DONE', failure: null,
    },
  };
}

const authorization = {
  recordType: 'ATTEMPT_5_AUTHORIZATION_STAGES', schemaVersion: 1,
  staticImplementation: { authorized: true, reference: 'APPROVED_FOR_TEST_FIRST_CONVERTER_ENFORCEMENT_ADAPTER_ONLY' },
  converterPreflight: { authorized: false, reference: null },
  converterGate: { authorized: false, reference: null },
  attemptExecution: { authorized: false, reference: null },
};

test('static authorization is frozen and keeps every execution stage false', () => {
  assert.deepEqual(ATTEMPT5_AUTHORIZATION_STAGES, {
    staticImplementationAuthorized: true,
    converterPreflightAuthorized: false,
    converterGateAuthorized: false,
    executionAuthorized: false,
  });
  assert.equal(Object.isFrozen(ATTEMPT5_AUTHORIZATION_STAGES), true);
  assert.deepEqual(ATTEMPT5_CONVERTER_LIMITS, {
    totalMs: 20_000, childMs: 17_000, finalizationMs: 3_000, handshakeMs: 5_000,
    termGraceMs: 500, outputBytesPerChannel: 1024, outputChunksPerChannel: 8,
  });
});

test('factory is import-inert and hashes only when a deterministic plan is explicitly built', () => {
  let calls = 0;
  const adapter = createAttempt5ConverterEnforcement({ sha256: (value: string) => { calls++; return fakeSha256(value); } });
  assert.equal(calls, 0);
  const plan = adapter.buildPlan(fixtures());
  assert.ok(calls > 0);
  assert.equal(plan.profile.startsWith('(version 1)\n(deny default)\n'), true);
  assert.match(plan.profile, /\(deny network\*\)/);
  assert.match(plan.profile, /\(deny process-fork\)/);
  assert.doesNotMatch(plan.profile, /\(allow default\)/);
  assert.equal(adapter.validatePlan(plan, fixtures()), true);
  assert.deepEqual(adapter.buildPlan(fixtures()), plan);
});

test('plan closes executable, argv, environment, cwd and descriptors exactly', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const facts = fixtures();
  const plan = adapter.buildPlan(facts);
  assert.equal(plan.executable, '/usr/bin/sandbox-exec');
  assert.deepEqual(plan.args, ['-f', `${facts.root.canonicalTempRoot}/seatbelt.sb`, '/opt/node/bin/node',
    facts.inputs.checkerRealpath, '--owned-conversion-child', facts.root.canonicalTempRoot]);
  assert.deepEqual(plan.env, {
    TMPDIR: `${facts.root.canonicalTempRoot}/runtime-tmp`, TMP: `${facts.root.canonicalTempRoot}/runtime-tmp`,
    TEMP: `${facts.root.canonicalTempRoot}/runtime-tmp`, WRANGLER_SEND_METRICS: 'false',
    CLOUDFLARE_CF_FETCH_ENABLED: 'false',
  });
  assert.equal(plan.cwd, facts.root.canonicalTempRoot);
  assert.deepEqual(plan.stdio, ['ignore', 'pipe', 'pipe', 'pipe']);
  assert.equal(plan.shell, false);
  assert.equal(plan.detached, true);
  assert.equal(plan.expectedPgid, 'SPAWNED_CHILD_PID');
});

test('host and binary matrix rejects non-Darwin, aliases, hashes, ownership and modes', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const base = fixtures();
  const invalid = [
    { ...base.host, platform: 'linux' }, { ...base.host, arch: 'x64' },
    { ...base.host, sandboxExec: { ...base.host.sandboxExec, path: '/bin/sandbox-exec' } },
    { ...base.host, sandboxExec: { ...base.host.sandboxExec, sha256: 'not-a-hash' } },
    { ...base.host, sandboxExec: { ...base.host.sandboxExec, ownerUid: 501 } },
    { ...base.host, sandboxExec: { ...base.host.sandboxExec, mode: 0o777 } },
    { ...base.host, node: { ...base.host.node, realpath: '/opt/node/bin/node-alias' } },
    { ...base.host, node: { ...base.host.node, symlink: true } },
    { ...base.host, node: { ...base.host.node, executable: false } },
    { ...base.host, node: { ...base.host.node, path: '/usr/bin/sandbox-exec', realpath: '/usr/bin/sandbox-exec' } },
    { ...base.host, token: 'extra' },
  ];
  for (const host of invalid) {
    assert.equal(adapter.validateHostFacts(host), false);
    assert.throws(() => adapter.buildPlan({ ...base, host }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
  }
});

test('root and input matrix rejects broad, aliased, unowned or drifting facts', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const base = fixtures();
  const invalidRoots = [
    { ...base.root, canonicalTempRoot: '/' },
    { ...base.root, canonicalTempRoot: `${base.root.canonicalTempRoot}/../escape` },
    { ...base.root, initial: { ...base.root.initial, symlink: true } },
    { ...base.root, initial: { ...base.root.initial, ownerUid: 0 } },
    { ...base.root, initial: { ...base.root.initial, mode: 0o755 } },
    { ...base.root, trustedTempAncestor: '/private/other' },
    { ...base.root, runtimeTmp: { ...base.root.runtimeTmp, dev: 10 } },
    { ...base.root, current: { ...base.root.current, ino: 999 } },
  ];
  for (const root of invalidRoots) assert.throws(() => adapter.buildPlan({ ...base, root }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
  const invalidInputs = [
    { ...base.inputs, checkerRealpath: `${base.inputs.checkerRealpath}/../alias` },
    { ...base.inputs, adapterSha256: 'bad' },
    { ...base.inputs, exactReadFiles: [...base.inputs.exactReadFiles, base.inputs.exactReadFiles[0]] },
    { ...base.inputs, systemReadSubpaths: ['/System/Library', base.host.homeRealpath] },
    { ...base.inputs, systemReadSubpaths: ['/System/Library', base.host.workspaceRealpath] },
    { ...base.inputs, systemReadSubpaths: ['/System/Library', '/Users'] },
    { ...base.inputs, systemReadSubpaths: ['/System/Library', '/opt/lib'] },
    { ...base.inputs, exactReadFiles: [...base.inputs.exactReadFiles, { path: `${base.host.homeRealpath}/.ssh/config`, sha256: HEX_A }] },
    { ...base.inputs, traversalPaths: [...base.inputs.traversalPaths, '/private/secret'] },
    { ...base.inputs, traversalPaths: [...base.inputs.traversalPaths].reverse() },
    { ...base.inputs, extra: true },
  ];
  for (const inputs of invalidInputs) assert.throws(() => adapter.buildPlan({ ...base, inputs }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
});

test('execution-plan negative matrix blocks env inheritance, injection, cwd and descriptor drift', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const facts = fixtures();
  const plan = adapter.buildPlan(facts);
  const invalid = [
    { ...plan, executable: '/bin/sh' },
    { ...plan, args: [...plan.args, '--eval'] },
    { ...plan, args: plan.args.with(4, '--import') },
    { ...plan, args: plan.args.with(4, '--require') },
    { ...plan, args: plan.args.with(4, '--loader') },
    { ...plan, args: plan.args.with(4, '--inspect') },
    { ...plan, args: plan.args.with(4, '--env-file=.env') },
    { ...plan, env: { ...plan.env, PATH: '/bin' } },
    { ...plan, env: { ...plan.env, HOME: '/Users/example' } },
    { ...plan, env: { ...plan.env, NODE_OPTIONS: '--require=x' } },
    { ...plan, env: { ...plan.env, NODE_PATH: '/tmp' } },
    { ...plan, env: { ...plan.env, PNP_LOADER: '/tmp/pnp.js' } },
    { ...plan, env: { ...plan.env, DYLD_INSERT_LIBRARIES: '/tmp/x' } },
    { ...plan, env: { ...plan.env, HTTPS_PROXY: 'http://proxy' } },
    { ...plan, env: { ...plan.env, TOKEN: 'private' } },
    { ...plan, env: { ...plan.env, MINIFLARE_WORKERD_PATH: '/tmp/workerd' } },
    { ...plan, cwd: '/Users/example/project' },
    { ...plan, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] },
    { ...plan, stdio: ['ignore', 'inherit', 'pipe', 'pipe'] },
    { ...plan, stdio: ['ignore', 'pipe', 'inherit', 'pipe'] },
    { ...plan, stdio: ['ignore', 'pipe', 'pipe'] },
    { ...plan, stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] },
    { ...plan, shell: true },
    { ...plan, extra: true },
  ];
  for (const candidate of invalid) assert.equal(adapter.validatePlan(candidate, facts), false);
});

test('profile validator rejects non-canonical or widened Seatbelt rules', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const facts = fixtures();
  const plan = adapter.buildPlan(facts);
  for (const profile of [
    plan.profile.replace('(deny default)', '(allow default)'),
    `${plan.profile}(allow network*)\n`,
    `${plan.profile}(allow file-write* (subpath "/Users/example"))\n`,
    `${plan.profile}(allow file-read* (subpath "/Users/example/project"))\n`,
    plan.profile.replace('(deny process-fork)', '(allow process-fork)'),
    plan.profile + '\n',
  ]) assert.equal(adapter.validateProfile(profile, facts), false);
});

test('capabilities require closed observed probes; boolean claims and wrap functions prove nothing', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const plan = adapter.buildPlan(fixtures());
  const proof = capabilityProof(plan);
  assert.equal(adapter.validateCapabilityProof(proof, plan), true);
  assert.equal(adapter.validateCapabilityProof({ verified: true, networkDenied: true,
    extraSubprocessDenied: true, filesystemConfined: true }, plan), false);
  assert.equal(adapter.validateCapabilityProof({ ...proof, wrapCommand: () => ({}) }, plan), false);
  const probe = proof.probes.networkDenied;
  for (const replacement of [
    { ...probe, observation: 'ALLOWED' }, { ...probe, enforcement: 'SELF_REPORTED' },
    { ...probe, completed: false }, { ...probe, timedOut: true }, { ...probe, classified: false },
    { ...probe, profileSha256: HEX_F },
  ]) assert.equal(adapter.validateCapabilityProof({ ...proof, probes: { ...proof.probes, networkDenied: replacement } }, plan), false);
  assert.equal(adapter.validateCapabilityProof({ ...proof,
    identities: { ...proof.identities, checkerSha256: HEX_F } }, plan), false);
});

test('lifecycle matrix rejects timeout, overflow, duplicate spawn, bad PGID, live group and uncertain cleanup', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const valid = lifecycleReceipt();
  assert.equal(adapter.validateLifecycleReceipt(valid), true);
  const invalid = [
    { ...valid, process: { ...valid.process, spawnCount: 2 } },
    { ...valid, process: { ...valid.process, pid: 0 } },
    { ...valid, process: { ...valid.process, pgid: 4002 } },
    { ...valid, process: { ...valid.process, groupStoppedObserved: false } },
    { ...valid, process: { ...valid.process, quiescent: false } },
    { ...valid, descriptors: { ...valid.descriptors, fd3: 'PIPE_OPEN' } },
    { ...valid, descriptors: { ...valid.descriptors, fd4PlusClosed: false } },
    { ...valid, output: { ...valid.output, stdoutClosed: false } },
    { ...valid, output: { ...valid.output, stderrEnded: false } },
    { ...valid, output: { ...valid.output, stdoutBytes: 1025 } },
    { ...valid, output: { ...valid.output, stdoutChunks: 9 } },
    { ...valid, output: { ...valid.output, overflow: true } },
    { ...valid, deadline: { ...valid.deadline, deadlineExceeded: true } },
    { ...valid, deadline: { ...valid.deadline, childDeadlineExceeded: true } },
    { ...valid, deadline: { ...valid.deadline, stopDeadlineExceeded: true } },
    { ...valid, deadline: { ...valid.deadline, cleanupDeadlineExceeded: true } },
    { ...valid, deadline: { ...valid.deadline, childElapsedMs: 17_001 } },
    { ...valid, deadline: { ...valid.deadline, childElapsedMs: 10_000, totalElapsedMs: 14_000 } },
    { ...valid, deadline: { ...valid.deadline, cleanupElapsedMs: 3_001,
      finalizationElapsedMs: 3_001, totalElapsedMs: 15_001 } },
    { ...valid, cleanup: { ...valid.cleanup, status: 'UNKNOWN_OR_FAILED' } },
    { ...valid, cleanup: { ...valid.cleanup, forceUsed: true } },
    { ...valid, cleanup: { ...valid.cleanup, tempRootRemoved: false } },
  ];
  for (const receipt of invalid) assert.equal(adapter.validateLifecycleReceipt(receipt), false);
});

test('converter report predicate requires exactly three closed ordered variants', () => {
  const { adapter, report, expectedReport, plan } = converterScenario();
  assert.equal(adapter.validateConverterReport(report, expectedReport, plan), true);
  const invalid = [
    { ...report, variants: report.variants.slice(0, 2) },
    { ...report, variants: [...report.variants].reverse() },
    { ...report, variants: [...report.variants, report.variants[0]] },
    { ...report, variants: report.variants.map((item: ReportVariant, index: number) => index ? item : { ...item, checks: item.checks.with(0, false) }) },
    { ...report, variants: report.variants.map((item: ReportVariant, index: number) => index ? item : { ...item, count: 2 }) },
    { ...report, hash: HEX_F },
    { ...report, executionAuthorized: true },
  ];
  for (const candidate of invalid) assert.equal(adapter.validateConverterReport(candidate, expectedReport, plan), false);
  assert.equal(adapter.validateConverterReport(report,
    { ...expectedReport, sourceFreezeSha256: HEX_A }, plan), false);
});

test('static receipt never commits PASS or enables converter import, including with valid synthetic facts', () => {
  const { adapter, facts, plan, expectedReport, report } = converterScenario();
  const bundle = {
    authorization, facts, plan, capabilityProof: capabilityProof(plan),
    lifecycle: lifecycleReceipt(report), expectedReport, converterReport: report,
  };
  assert.deepEqual(adapter.evaluateStaticReceipt(bundle), {
    recordType: 'ATTEMPT_5_STATIC_CONFINEMENT_RESULT', schemaVersion: 1,
    status: 'STATIC_READY_NOT_AUTHORIZED', result: 'BLOCKED', reason: 'AUTHORIZATION_STAGES_CLOSED',
    committedPass: false, converterImportAllowed: false, converterPreflightAuthorized: false,
    converterGateAuthorized: false, executionAuthorized: false,
  });
  const negatives = [
    { ...bundle, authorization: { ...authorization, converterPreflight: { authorized: true, reference: 'unexpected' } } },
    { ...bundle, plan: { ...plan, cwd: '/tmp' } },
    { ...bundle, capabilityProof: { verified: true } },
    { ...bundle, lifecycle: { ...bundle.lifecycle, process: { ...bundle.lifecycle.process, spawnCount: 2 } } },
    { ...bundle, converterReport: { ...bundle.converterReport, hash: HEX_F } },
  ];
  for (const candidate of negatives) {
    const result = adapter.evaluateStaticReceipt(candidate);
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.result, 'RED');
    assert.equal(result.committedPass, false);
    assert.equal(result.converterImportAllowed, false);
    assert.equal(result.converterPreflightAuthorized, false);
    assert.equal(result.converterGateAuthorized, false);
    assert.equal(result.executionAuthorized, false);
  }
});

test('QA-A5-CONFINEMENT-01 RED: temp ancestor/root must be external, identified and immediate', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const base = fixtures();
  const canonicalTempRoot = `${base.host.workspaceRealpath}/folego-attempt5-manifest-QA`;
  const identity = { ...base.root.initial, realpath: canonicalTempRoot };
  const root = {
    ...base.root,
    trustedTempAncestor: base.host.workspaceRealpath,
    canonicalTempRoot,
    ancestorInitial: { ...base.root.ancestorInitial, realpath: base.host.workspaceRealpath },
    ancestorCurrent: { ...base.root.ancestorCurrent, realpath: base.host.workspaceRealpath },
    initial: identity,
    current: { ...identity },
    runtimeTmp: { ...base.root.runtimeTmp, realpath: `${canonicalTempRoot}/runtime-tmp` },
    profile: { ...base.root.profile, realpath: `${canonicalTempRoot}/seatbelt.sb` },
  };
  assert.equal(adapter.validateRootFacts(root, base.host), false);
  assert.throws(() => adapter.buildPlan({ ...base, root }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
  const nested = { ...base.root, canonicalTempRoot: `${base.root.trustedTempAncestor}/nested/folego-attempt5-manifest-QA` };
  assert.equal(adapter.validateRootFacts(nested, base.host), false);
  const homeAncestor = { ...base.root, trustedTempAncestor: '/Users',
    canonicalTempRoot: '/Users/folego-attempt5-manifest-QA',
    ancestorInitial: { ...base.root.ancestorInitial, realpath: '/Users' },
    ancestorCurrent: { ...base.root.ancestorCurrent, realpath: '/Users' } };
  assert.equal(adapter.validateRootFacts(homeAncestor, base.host), false);
});

test('QA-A5-CONFINEMENT-02 RED: profile fact binds exact canonical bytes and derived digest', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const base = fixtures();
  const legacyPlan = adapter.buildPlan(base);
  assert.equal(Object.hasOwn(base.root.profile, 'bytes'), true);
  assert.equal(Object.hasOwn(base.root.profile, 'sha256'), true);
  assert.equal(base.root.profile.sha256, fakeSha256(base.root.profile.contents));
  assert.equal(legacyPlan.profile, base.root.profile.contents);
  assert.equal(legacyPlan.profileSha256, base.root.profile.sha256);
  const staleBytes = { ...base.root, profile: { ...base.root.profile,
    contents: `${base.root.profile.contents}(allow default)\n` } };
  assert.equal(adapter.validateRootFacts(staleBytes, base.host), false);
  const widenedContents = `${base.root.profile.contents}(allow default)\n`;
  const widenedProfile = { ...base.root.profile, contents: widenedContents,
    bytes: new TextEncoder().encode(widenedContents).byteLength, sha256: fakeSha256(widenedContents) };
  const widened = { ...base.root, profile: widenedProfile, profileCurrent: { ...widenedProfile } };
  assert.equal(adapter.validateRootFacts(widened, base.host), true);
  assert.throws(() => adapter.buildPlan({ ...base, root: widened }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
});

test('QA-A5-CONFINEMENT-03 RED: inventory membership and source/input digests are derived, not declared', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const base = fixtures();
  const stale = {
    ...base.inputs,
    inputSetSha256: HEX_A,
    sourceAllowlistSha256: HEX_B,
    exactReadFiles: base.inputs.exactReadFiles.filter(item => item.path !== base.inputs.adapterRealpath
      && item.path !== base.inputs.helperRealpath),
  };
  assert.throws(() => adapter.buildPlan({ ...base, inputs: stale }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
  for (const inputs of [
    { ...base.inputs, inputSetSha256: HEX_A },
    { ...base.inputs, sourceAllowlistSha256: HEX_B },
    { ...base.inputs, exactReadFiles: base.inputs.exactReadFiles.map((item, index) => index === 0
      ? { ...item, realpath: `${item.realpath}.alias` } : item) },
    { ...base.inputs, exactReadFiles: [...base.inputs.exactReadFiles, base.inputs.exactReadFiles[0]] },
    { ...base.inputs, exactReadFiles: [...base.inputs.exactReadFiles].reverse() },
  ]) assert.throws(() => adapter.buildPlan({ ...base, inputs }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
});

test('QA-A5-CONFINEMENT-04 RED: self-consistent duplicate variants lack expected provenance', () => {
  const { adapter, report: original, expectedReport, plan } = converterScenario();
  const variants = original.variants.map((variant: ReportVariant) => ({
    ...variant,
    input: original.variants[0].input,
    manifest: original.variants[0].manifest,
  }));
  const forged = { ...original, variants,
    hash: fakeSha256(JSON.stringify({ provenance: original.provenance, variants })) };
  assert.equal(adapter.validateConverterReport(forged, expectedReport, plan), false);
  const swappedExpected = { ...expectedReport, variants: [...expectedReport.variants].reverse() };
  assert.equal(adapter.validateConverterReport(original, swappedExpected, plan), false);
  const duplicateMaterials = expectedReport.materials.map((item: VariantMaterial) => ({ ...item,
    inputBytes: expectedReport.materials[0].inputBytes,
    manifestBytes: expectedReport.materials[0].manifestBytes }));
  assert.throws(() => adapter.buildReportExpectation({ plan, sourceFreezeSha256: HEX_F,
    variants: duplicateMaterials }), /ATTEMPT5_CONVERTER_EXPECTATION_INVALID/);
  const badChecks = original.variants.map((item: ReportVariant, index: number) => index === 0
    ? { ...item, checks: item.checks.with(0, false) } : item);
  const checksForged = { ...original, variants: badChecks,
    hash: fakeSha256(JSON.stringify({ provenance: original.provenance, variants: badChecks })) };
  assert.equal(adapter.validateConverterReport(checksForged, expectedReport, plan), false);
});

test('QA-A5-CONFINEMENT-05 RED: nested getters and toJSON remain unobserved', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const facts = fixtures();
  const plan = adapter.buildPlan(facts);
  let getterCalls = 0;
  let toJsonCalls = 0;
  const env = {
    TMP: plan.env.TMP,
    TEMP: plan.env.TEMP,
    WRANGLER_SEND_METRICS: plan.env.WRANGLER_SEND_METRICS,
    CLOUDFLARE_CF_FETCH_ENABLED: plan.env.CLOUDFLARE_CF_FETCH_ENABLED,
    toJSON: () => { toJsonCalls++; return {}; },
  };
  Object.defineProperty(env, 'TMPDIR', { enumerable: true, get: () => { getterCalls++; return plan.env.TMPDIR; } });
  assert.equal(adapter.validatePlan({ ...plan, env }, facts), false);
  assert.equal(getterCalls, 0);
  assert.equal(toJsonCalls, 0);
  const getterOnlyEnv: Record<string, unknown> = { TMP: plan.env.TMP, TEMP: plan.env.TEMP,
    WRANGLER_SEND_METRICS: plan.env.WRANGLER_SEND_METRICS,
    CLOUDFLARE_CF_FETCH_ENABLED: plan.env.CLOUDFLARE_CF_FETCH_ENABLED };
  Object.defineProperty(getterOnlyEnv, 'TMPDIR', { enumerable: true,
    get: () => { getterCalls++; return plan.env.TMPDIR; } });
  assert.equal(adapter.validatePlan({ ...plan, env: getterOnlyEnv }, facts), false);
  const { report, expectedReport } = converterScenario();
  const hostileVariant = { ...report.variants[0] };
  Object.defineProperty(hostileVariant, 'input', { enumerable: true,
    get: () => { getterCalls++; return report.variants[0].input; } });
  assert.equal(adapter.validateConverterReport({ ...report,
    variants: [hostileVariant, ...report.variants.slice(1)] }, expectedReport, plan), false);
  assert.equal(getterCalls, 0);
});

test('QA-A5-CONFINEMENT-06 RED: handshake elapsed is observed and bounded by both cutoffs', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const base = lifecycleReceipt();
  const deadline = { ...base.deadline, handshakeElapsedMs: 5_000, handshakeCutoffRemainingMs: 5_000 };
  assert.equal(adapter.validateLifecycleReceipt({ ...base, deadline }), true);
  const missingElapsed: Record<string, unknown> = { ...deadline };
  Reflect.deleteProperty(missingElapsed, 'handshakeElapsedMs');
  assert.equal(adapter.validateLifecycleReceipt({ ...base, deadline: missingElapsed }), false);
  assert.equal(adapter.validateLifecycleReceipt({ ...base,
    deadline: { ...deadline, handshakeElapsedMs: 5_001 } }), false);
  assert.equal(adapter.validateLifecycleReceipt({ ...base,
    deadline: { ...deadline, handshakeElapsedMs: -1 } }), false);
  assert.equal(adapter.validateLifecycleReceipt({ ...base,
    deadline: { ...deadline, handshakeCutoffRemainingMs: 4_999 } }), false);
});

test('QA-A5-CONFINEMENT-03-R1 RED: closed inventory accepts complete multi-file dependency closure only', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const base = fixtures();
  const required = base.inputs.exactReadFiles.map((item: InventoryRecord) => ({ ...item, kind: 'REQUIRED',
    packageName: ['NODE', 'SANDBOX_EXEC'].includes(item.role) ? 'darwin-host' : 'folego-static',
    packageVersion: 'frozen-v1', closureId: `required-${item.role.toLowerCase()}`, provenanceSha256: HEX_A }));
  const dependencyBase = '/Users/example/project/node_modules/miniflare/dist';
  const dependencies: InventoryRecord[] = [
    { kind: 'DEPENDENCY', role: 'PACKAGE_FILE', path: `${dependencyBase}/index.mjs`,
      realpath: `${dependencyBase}/index.mjs`, ...regularIdentity(801), bytes: 301, sha256: HEX_A, packageName: 'miniflare',
      packageVersion: '4.0.0-frozen', closureId: 'miniflare-runtime-v1', provenanceSha256: HEX_A },
    { kind: 'DEPENDENCY', role: 'PACKAGE_FILE', path: `${dependencyBase}/shared.mjs`,
      realpath: `${dependencyBase}/shared.mjs`, ...regularIdentity(802), bytes: 302, sha256: HEX_B, packageName: 'miniflare',
      packageVersion: '4.0.0-frozen', closureId: 'miniflare-runtime-v1', provenanceSha256: HEX_A },
  ];
  let inventory = closeInventory([...required, ...dependencies]);
  let inputs = { ...base.inputs, exactReadFiles: inventory,
    traversalPaths: [...base.inputs.traversalPaths, '/Users/example/project/node_modules',
      '/Users/example/project/node_modules/miniflare', dependencyBase].sort(bytewise) };
  const noBroadProfile = profileContents(base.host, base.root,
    { ...inputs, systemReadSubpaths: [] });
  const profile = { ...base.root.profile, contents: noBroadProfile,
    bytes: new TextEncoder().encode(noBroadProfile).byteLength, sha256: fakeSha256(noBroadProfile) };
  const root = { ...base.root, profile, profileCurrent: { ...profile } };
  inventory = closeInventory(inventory.map(item => item.role === 'PROFILE'
    ? { ...item, bytes: profile.bytes, sha256: profile.sha256 } : item));
  inputs = { ...inputs, exactReadFiles: inventory };
  const trustedInventoryAuthority = manualTrustedAuthority(base.host, root, inputs);
  const digests = adapter.deriveInputDigests({ host: base.host, root, inputs, trustedInventoryAuthority });
  inputs = { ...inputs, ...digests };
  assert.doesNotThrow(() => adapter.buildPlan({ host: base.host, root, inputs, trustedInventoryAuthority }));
  const missing = { ...inputs, exactReadFiles: inputs.exactReadFiles.filter(item => item.role !== 'CHECKER') };
  assert.throws(() => adapter.buildPlan({ host: base.host, root, inputs: missing,
    trustedInventoryAuthority }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
  const unknown = { ...inputs, exactReadFiles: inputs.exactReadFiles.map(item => item.role === 'PACKAGE_FILE'
    ? { ...item, role: 'UNKNOWN_PACKAGE_ROLE' } : item) };
  assert.throws(() => adapter.buildPlan({ host: base.host, root, inputs: unknown,
    trustedInventoryAuthority }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
  const alias = { ...inputs, exactReadFiles: inputs.exactReadFiles.map((item, index) => index === 1
    ? { ...item, realpath: inputs.exactReadFiles[0]!.realpath } : item) };
  assert.throws(() => adapter.buildPlan({ host: base.host, root, inputs: alias,
    trustedInventoryAuthority }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
  const broad = { ...inputs, exactReadFiles: inputs.exactReadFiles.map((item, index) => index === 0
    ? { ...item, path: base.host.workspaceRealpath, realpath: base.host.workspaceRealpath } : item) };
  assert.throws(() => adapter.buildPlan({ host: base.host, root, inputs: broad,
    trustedInventoryAuthority }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
});

test('QA-A5-CONFINEMENT-06-R1 RED: handshake cannot outlive child or total timeline', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const base = lifecycleReceipt();
  const impossible = { ...base.deadline, handshakeElapsedMs: 5_000, childElapsedMs: 100,
    totalElapsedMs: 200, stopElapsedMs: 0, cleanupElapsedMs: 100, finalizationElapsedMs: 100 };
  assert.equal(adapter.validateLifecycleReceipt({ ...base, deadline: impossible }), false);
});

test('QA-A5-CONFINEMENT-03-R2-A RED: separate trusted inventory authority is mandatory', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const base = fixtures();
  const dependencyBase = '/Users/example/project/node_modules/miniflare/dist';
  const additions: InventoryRecord[] = [
    { kind: 'DEPENDENCY', role: 'PACKAGE_FILE', path: `${dependencyBase}/index.mjs`,
      realpath: `${dependencyBase}/index.mjs`, ...regularIdentity(901), bytes: 401, sha256: HEX_A,
      packageName: 'miniflare', packageVersion: '4.0.0-frozen', closureId: 'miniflare-runtime-v1',
      provenanceSha256: HEX_A },
    { kind: 'DEPENDENCY', role: 'PACKAGE_FILE', path: `${dependencyBase}/shared.mjs`,
      realpath: `${dependencyBase}/shared.mjs`, ...regularIdentity(902), bytes: 402, sha256: HEX_B,
      packageName: 'miniflare', packageVersion: '4.0.0-frozen', closureId: 'miniflare-runtime-v1',
      provenanceSha256: HEX_A },
  ];
  let inventory = closeInventory([...base.inputs.exactReadFiles, ...additions]);
  let inputs = { ...base.inputs, exactReadFiles: inventory,
    traversalPaths: [...base.inputs.traversalPaths, '/Users/example/project/node_modules',
      '/Users/example/project/node_modules/miniflare', dependencyBase].sort(bytewise) };
  let contents = profileContents(base.host, base.root, inputs);
  let profile = { ...base.root.profile, contents,
    bytes: new TextEncoder().encode(contents).byteLength, sha256: fakeSha256(contents) };
  let root = { ...base.root, profile, profileCurrent: { ...profile } };
  inventory = closeInventory(inventory.map(item => item.role === 'PROFILE'
    ? { ...item, bytes: profile.bytes, sha256: profile.sha256 } : item));
  inputs = { ...inputs, exactReadFiles: inventory };
  const trustedInventoryAuthority = manualTrustedAuthority(base.host, root, inputs);
  const digests = adapter.deriveInputDigests({ host: base.host, root, inputs, trustedInventoryAuthority });
  inputs = { ...inputs, ...digests };
  const staticPlan = adapter.buildPlan({ host: base.host, root, inputs, trustedInventoryAuthority });
  assert.equal(staticPlan.staticMatch, true);
  assert.equal(staticPlan.executionEligible, false);
  assert.equal(staticPlan.runnable, false);
  assert.equal(staticPlan.verified, false);
  assert.equal(staticPlan.status, 'PREPARATION_ONLY');
  assert.equal(staticPlan.result, 'BLOCKED');
  const missingAuthority = adapter.buildPlan({ host: base.host, root, inputs });
  assert.deepEqual({ status: missingAuthority.status, result: missingAuthority.result,
    staticMatch: missingAuthority.staticMatch, executionEligible: missingAuthority.executionEligible,
    runnable: missingAuthority.runnable, verified: missingAuthority.verified },
  { status: 'PREPARATION_ONLY', result: 'BLOCKED', staticMatch: false,
    executionEligible: false, runnable: false, verified: false });
  assert.throws(() => adapter.buildPlan({ host: base.host, root, inputs,
    trustedInventoryAuthority: { ...trustedInventoryAuthority } }),
  /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
  const staleCount = Object.freeze({ ...trustedInventoryAuthority,
    count: trustedInventoryAuthority.count - 1 });
  assert.throws(() => adapter.buildPlan({ host: base.host, root, inputs,
    trustedInventoryAuthority: staleCount }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
  for (const authority of [manualTrustedAuthority(base.host, root, inputs, false),
    manualTrustedAuthority(base.host, root, inputs, true, 'PREPARATION_ONLY')]) {
    const blocked = adapter.buildPlan({ host: base.host, root, inputs,
      trustedInventoryAuthority: authority });
    assert.equal(blocked.status, 'PREPARATION_ONLY');
    assert.equal(blocked.result, 'BLOCKED');
    assert.equal(blocked.staticMatch, false);
    assert.equal(blocked.executionEligible, false);
    assert.equal(blocked.runnable, false);
    assert.equal(blocked.verified, false);
  }

  const truncatedInventory = closeInventory(inventory.filter(item => item.path !== `${dependencyBase}/shared.mjs`));
  let truncatedInputs = { ...inputs, exactReadFiles: truncatedInventory };
  contents = profileContents(base.host, base.root, truncatedInputs);
  profile = { ...base.root.profile, contents,
    bytes: new TextEncoder().encode(contents).byteLength, sha256: fakeSha256(contents) };
  root = { ...base.root, profile, profileCurrent: { ...profile } };
  truncatedInputs = { ...truncatedInputs, exactReadFiles: closeInventory(truncatedInventory.map(item =>
    item.role === 'PROFILE' ? { ...item, bytes: profile.bytes, sha256: profile.sha256 } : item)) };
  assert.throws(() => adapter.deriveInputDigests({ host: base.host, root, inputs: truncatedInputs,
    trustedInventoryAuthority }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
  const locallyRecomputedUnvalidated = manualTrustedAuthority(base.host, root, truncatedInputs, false);
  const locallyBlocked = adapter.buildPlan({ host: base.host, root, inputs: truncatedInputs,
    trustedInventoryAuthority: locallyRecomputedUnvalidated });
  assert.equal(locallyBlocked.staticMatch, false);
  assert.equal(locallyBlocked.executionEligible, false);
  assert.equal(locallyBlocked.result, 'BLOCKED');

  let requiredOnly = closeInventory(inventory.filter(item => item.kind === 'REQUIRED'));
  let requiredInputs = { ...inputs, exactReadFiles: requiredOnly,
    traversalPaths: [...base.inputs.traversalPaths] };
  contents = profileContents(base.host, base.root, requiredInputs);
  profile = { ...base.root.profile, contents,
    bytes: new TextEncoder().encode(contents).byteLength, sha256: fakeSha256(contents) };
  root = { ...base.root, profile, profileCurrent: { ...profile } };
  requiredOnly = closeInventory(requiredOnly.map(item => item.role === 'PROFILE'
    ? { ...item, bytes: profile.bytes, sha256: profile.sha256 } : item));
  requiredInputs = { ...requiredInputs, exactReadFiles: requiredOnly };
  assert.throws(() => adapter.deriveInputDigests({ host: base.host, root, inputs: requiredInputs,
    trustedInventoryAuthority }), /ATTEMPT5_CONFINEMENT_FACTS_INVALID/);
});

test('QA-A5-CONFINEMENT-03-R2-B RED: every inventory row carries closed regular-file identity', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  const base = fixtures();
  const row = base.inputs.exactReadFiles[0]!;
  assert.equal(Object.hasOwn(row, 'fileType'), true);
  assert.equal(Object.hasOwn(row, 'symlink'), true);
  assert.equal(Object.hasOwn(row, 'dev'), true);
  assert.equal(Object.hasOwn(row, 'ino'), true);
  assert.equal(Object.hasOwn(row, 'mode'), true);
  assert.equal(Object.hasOwn(row, 'ownerUid'), true);
  const mutatedRows = (replacement: Record<string, unknown>) => closeInventory(
    base.inputs.exactReadFiles.map((item, index) => index === 0
      ? { ...item, ...replacement } as InventoryRecord : item));
  for (const path of ['/Users', '/Users/example', '/Users/other',
    '/Users/example/project/node_modules/*', '/Users/example/project/file?.mjs',
    '/Users/example/project/file[x].mjs', '/Users/example/project/src',
    '/Users/example/project/trailing/', '/Users/example/project/../escape.mjs',
    '/Users/example/project/bad\0name.mjs']) {
    const inputs = { ...base.inputs, exactReadFiles: mutatedRows({ path, realpath: path }) };
    const authority = manualTrustedAuthority(base.host, base.root, inputs);
    assert.equal(adapter.validateTrustedInventoryAuthority(authority, base.host, base.root, inputs), false);
  }
  for (const replacement of [{ fileType: 'directory' }, { symlink: true }, { dev: 0 }, { ino: 0 },
    { dev: Number.MAX_SAFE_INTEGER + 1 }, { ino: Number.MAX_SAFE_INTEGER + 1 }, { mode: 0o10000 },
    { ownerUid: -1 }]) {
    const inputs = { ...base.inputs, exactReadFiles: mutatedRows(replacement) };
    const authority = manualTrustedAuthority(base.host, base.root, inputs);
    assert.equal(adapter.validateTrustedInventoryAuthority(authority, base.host, base.root, inputs), false);
  }
  const hardlinkRows = closeInventory(base.inputs.exactReadFiles.map((item, index) => index === 1
    ? { ...item, dev: row.dev, ino: row.ino } : item));
  const hardlinkInputs = { ...base.inputs, exactReadFiles: hardlinkRows };
  const hardlinkAuthority = manualTrustedAuthority(base.host, base.root, hardlinkInputs);
  assert.equal(adapter.validateTrustedInventoryAuthority(hardlinkAuthority,
    base.host, base.root, hardlinkInputs), false);
});

test('QA-A5-CONFINEMENT-03-R3-A RED: verifier exports no self-attesting trust-anchor builder', () => {
  const adapter = createAttempt5ConverterEnforcement({ sha256: fakeSha256 });
  assert.equal(Object.hasOwn(adapter, 'buildInventoryCommitment'), false);
});
