import assert from 'node:assert/strict';
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { hostname, tmpdir, userInfo } from 'node:os';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { fstatSync, readSync, readdirSync, writeFileSync, writeSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FD_PROTOCOL, expectedAttestation, frameBytes, frameReader, sha256 as protocolSha256,
  validateAttestation } from '../../qa/saas-01-hosted-h5-checkpoint/g1-network-r3-20261202-01/guard/g1-fd-peer-protocol-r4.mjs';

// R4 source revision: FD4 attestation must precede the FD3 receipt.

// These literals are filled only from the reviewed G0 freeze in a new source
// revision. In particular, no argv/env value may choose a browser or session.
const FREEZE = Object.freeze({
  headless: null, webkitExecutablePath: null, webkitBundlePath: null, webkitBundleSha256: null,
  host: null, userId: null, osSessionId: null, osSessionMethod: null,
  displayId: null, displayMethod: null, outputPath: null,
  nodePath: null, nodeSha256: null, sandboxExecSha256: null, lsofSha256: null,
  pythonPath: '/usr/bin/python3', pythonSha256: null,
  fdWrapperSha256: '4039bc68d5abb3444cc4689c9f6b65d5f4be1959d323f338727aba1348e0c07f',
  fdProtocolSha256: '2430b894912ac8e2c69b79a445fad829f176fd7ea59fabbef1117bb77e889260',
  pythonClosurePath: null, pythonClosureSha256: null,
  playwrightManifestPath: null, playwrightManifestSha256: null,
  profileSha256: '9fdcca27373dfb4ab85b3bae582c767caa6b8b61d458e9746fe19ff5bc488d9a',
  p1ReceiptPath: null, p1ReceiptSha256: null, p1QaPath: null, p1QaSha256: null,
  p1bReceiptPath: null, p1bReceiptSha256: null, p1bQaPath: null, p1bQaSha256: null,
  planSha256: 'd6088564ff694c76ef281eec2c73d3f554b00593b6fb429ab1c1619ff8d83f04',
  sourceApprovalPath: null, sourceApprovalSignaturePath: null, sourceApprovalPublicKeyPem: null,
});
const PACKAGE = fileURLToPath(new URL('../../', import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const PLAN = join(PACKAGE, 'qa/SAAS-01-AC10-H5-G1-NETWORK-RECOVERY-PLAN-R4-2026-12-02.md');
const OUTPUT_PARENT = join(PACKAGE, 'qa/saas-01-hosted-h5-checkpoint');
const PROFILE = join(OUTPUT_PARENT, 'g1-network-r3-20261202-01/guard/g1-webkit-5297.sb');
const FD_WRAPPER = join(OUTPUT_PARENT, 'g1-network-r3-20261202-01/guard/g1-fd-peer-exec-wrapper-r4.py');
const FD_PROTOCOL_SOURCE = join(OUTPUT_PARENT, 'g1-network-r3-20261202-01/guard/g1-fd-peer-protocol-r4.mjs');
const GUARD_DIR = join(OUTPUT_PARENT, 'g1-network-r3-20261202-01/guard');
const PYTHON_CLOSURE = join(GUARD_DIR, 'g1-python-closure-r4.json');
const PLAYWRIGHT_CLOSURE = join(GUARD_DIR, 'g1-playwright-closure-r4.json');
const PYTHON_ROOTS = [
  '/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework',
  '/System/Library/Frameworks/Python.framework', '/usr/lib/python3', '/Library/Apple/usr/lib/python3',
];
const PLAYWRIGHT_ROOTS = [join(PACKAGE, 'node_modules/@playwright/test'),
  join(PACKAGE, 'node_modules/playwright'), join(PACKAGE, 'node_modules/playwright-core')];
const SANDBOX_EXEC = '/usr/bin/sandbox-exec';
const LSOF = '/usr/sbin/lsof';
const G1_PORT = 5297;
const SAMPLE_MS = 60_000;
const CLEANUP_MS = 30_000;
const SAMPLE_ACK_GRACE_MS = 1_000;
const ORIGINAL_HTML = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>G1 original</title></head><body>G1 original</body></html>';
const AUXILIARY_HTML = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>G1 auxiliary</title></head><body>G1 auxiliary</body></html>';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const hex64 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const inside = (root, path) => path === root || path.startsWith(root + sep);
const closureEntryAllowed = (path, roots) => isAbsolute(path ?? '') && path === resolve(path)
  && !/(^|\/)(gate[-_ ]?b|auth|authorization)(\/|$)/i.test(path)
  && roots.some(root => inside(root, path));
async function scopedEvidenceFile(path, root, filename, exact = false) {
  if (!isAbsolute(path ?? '') || path !== resolve(path) || basename(path) !== filename
    || !inside(root, path) || path === root || (exact && path !== join(root, filename))
    || /(gate[-_ ]?b|auth)/i.test(relative(root, path))
    || !closureEntryAllowed(path, [root]) || await realpath(path) !== path) {
    throw new Error('G1_NETWORK_FILE_UNTRUSTED');
  }
  const info = await lstat(path);
  if (!info.isFile() || (info.mode & 0o022) !== 0 || ![0, process.getuid()].includes(info.uid)
    || (exact && dirname(path) !== root)) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
  return path;
}
const FAILURE_CODES = new Set([
  'G1_SESSION_METHOD_UNFROZEN',
  'G1_FREEZE_INCOMPLETE_OR_CHANGED', 'G1_BUNDLE_ENTRY_INVALID', 'G1_BUNDLE_LINK_ESCAPE',
  'G1_WEBKIT_BUNDLE_CHANGED', 'G1_WEBKIT_BUNDLE_READ_FAILED', 'G1_SUPERVISOR_REQUIRED',
  'G1_OUTPUT_NOT_FROZEN', 'G1_OUTPUT_NOT_PRIVATE', 'G1_WEBKIT_EXECUTABLE_CHANGED',
  'G1_SAMPLE_WINDOW_EXHAUSTED_DURING_SETUP', 'G1_PRECONDITION_FAILED',
  'G1_WORKER_PRECONDITION_FAILED', 'G1_TEMP_SETUP_FAILED', 'G1_BIND_FAILED',
  'G1_BROWSER_LAUNCH_FAILED', 'G1_ROUTE_FAILED', 'G1_NAVIGATION_FAILED',
  'G1_FOCUS_SAMPLE_FAILED', 'G1_SAMPLE_ACK_FAILED', 'G1_BROWSER_CLEANUP_FAILED',
  'G1_LISTENER_CLEANUP_FAILED', 'G1_PORT_STILL_OPEN', 'G1_TEMP_CLEANUP_FAILED',
  'G1_POSTCHECK_FAILED', 'G1_SUPERVISOR_INTERRUPTED', 'G1_EXTERNAL_ATTEMPT',
  'G1_CLEANUP_INCOMPLETE', 'G1_NO_VALID_SAMPLE', 'G1_UNKNOWN_FAILURE',
  'G1_WORKER_EVIDENCE_MISSING', 'G1_WORKER_FAILURE_UNCLASSIFIED',
  'G1_NETWORK_FREEZE_INCOMPLETE', 'G1_NETWORK_FILE_UNTRUSTED',
  'G1_NETWORK_FILE_CHANGED', 'G1_NETWORK_GUARD_UNPROVEN',
  'G1_FD_AUDIT_FAILED', 'G1_PORT_OCCUPIED_OR_UNKNOWN', 'G1_BIND_ADDRESS_CHANGED',
  'G1_SOURCE_APPROVAL_MISSING_OR_INVALID', 'G1_FD_PEER_UNPROVEN',
  'G1_FD_FRAME_INVALID',
]);
const failureCode = (error, fallback) => error instanceof Error && FAILURE_CODES.has(error.message)
  ? error.message : FAILURE_CODES.has(fallback) ? fallback : 'G1_UNKNOWN_FAILURE';

async function recordPreconditionRejection(error, startedAt) {
  await mkdir(OUTPUT_PARENT, { recursive: true });
  const parentInfo = await lstat(OUTPUT_PARENT);
  if (!parentInfo.isDirectory() || await realpath(OUTPUT_PARENT) !== OUTPUT_PARENT) throw new Error('G1_REJECTION_PARENT_INVALID');
  const output = join(OUTPUT_PARENT, `r4-g1-rejected-${Date.now()}-${randomBytes(8).toString('hex')}`);
  await mkdir(output, { mode: 0o700 });
  const evidence = { kind: 'H5_R4_G1_PRECONDITION_REJECTION', state: 'NO_GO_PRECONDITION',
    firstFailure: { code: failureCode(error, 'G1_PRECONDITION_FAILED') },
    command: { executable: process.execPath, argv: [SELF, '--probe'], cwd: PACKAGE },
    startedAt, finishedAt: new Date().toISOString(), exitCode: 1, browserStarted: false,
    retries: 0, traceExported: false, pythonPath: FREEZE.pythonPath,
    pythonSha256: FREEZE.pythonSha256, fdWrapperPath: FD_WRAPPER,
    fdWrapperSha256: FREEZE.fdWrapperSha256,
    probeSha256: hash(await readFile(SELF)), planSha256: hash(await readFile(PLAN)) };
  await writeFile(join(output, 'rejection.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
}

async function recordWorkerPreconditionFailure(output, error, sampleDeadline) {
  if (output !== FREEZE.outputPath) return;
  const info = await lstat(output);
  if (!info.isDirectory() || (info.mode & 0o777) !== 0o700
    || info.uid !== process.getuid() || await realpath(output) !== output) return;
  const evidence = { kind: 'H5_R4_G1_FOCUS_PROBE', state: 'HARNESS_OR_INFRA_FAIL',
    firstFailure: { code: failureCode(error, 'G1_WORKER_PRECONDITION_FAILED') },
    sampleDeadline, browserStarted: false, traceExported: false, cleanup: null };
  await writeFile(join(output, 'probe.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
}

async function verifyFrozenFile(path, expectedSha256) {
  if (!isAbsolute(path ?? '') || !hex64(expectedSha256)) throw new Error('G1_NETWORK_FREEZE_INCOMPLETE');
  const target = await realpath(path);
  const info = await stat(target);
  if (!info.isFile() || (info.mode & 0o022) !== 0 || ![0, process.getuid()].includes(info.uid)) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
  const digest = hash(await readFile(target));
  if (digest !== expectedSha256) throw new Error('G1_NETWORK_FILE_CHANGED');
  return { path: target, sha256: digest };
}

async function verifyPythonClosure() {
  if (FREEZE.pythonClosurePath !== PYTHON_CLOSURE || await realpath(PYTHON_CLOSURE) !== PYTHON_CLOSURE) throw new Error('G1_NETWORK_FREEZE_INCOMPLETE');
  const manifestFile = await verifyFrozenFile(FREEZE.pythonClosurePath, FREEZE.pythonClosureSha256);
  const manifest = JSON.parse(await readFile(manifestFile.path, 'utf8'));
  if (manifest.kind !== 'H5_R4_PYTHON_CLOSURE' || !Array.isArray(manifest.files)
    || manifest.files.length === 0 || !Array.isArray(manifest.modules)
    || manifest.modules.join(',') !== 'hashlib,json,os,socket,stat,struct,sys') {
    throw new Error('G1_NETWORK_FREEZE_INCOMPLETE');
  }
  for (const entry of manifest.files) {
    if (!Number.isSafeInteger(entry.size) || entry.size < 0) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
    if (!closureEntryAllowed(entry.path, PYTHON_ROOTS)
      || !closureEntryAllowed(await realpath(entry.path), PYTHON_ROOTS)) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
    await verifyFrozenFile(entry.path, entry.sha256);
    if ((await stat(entry.path)).size !== entry.size) throw new Error('G1_NETWORK_FILE_CHANGED');
  }
  return { path: manifestFile.path, sha256: FREEZE.pythonClosureSha256, count: manifest.files.length };
}

async function verifyPlaywrightClosure() {
  if (FREEZE.playwrightManifestPath !== PLAYWRIGHT_CLOSURE || await realpath(PLAYWRIGHT_CLOSURE) !== PLAYWRIGHT_CLOSURE) throw new Error('G1_NETWORK_FREEZE_INCOMPLETE');
  const manifestFile = await verifyFrozenFile(FREEZE.playwrightManifestPath, FREEZE.playwrightManifestSha256);
  const manifest = JSON.parse(await readFile(manifestFile.path, 'utf8'));
  if (manifest.kind !== 'H5_R4_PLAYWRIGHT_CLOSURE' || !Array.isArray(manifest.files)
    || manifest.files.length === 0) throw new Error('G1_NETWORK_FREEZE_INCOMPLETE');
  const installed = [];
  async function visit(path) {
    if (!closureEntryAllowed(path, PLAYWRIGHT_ROOTS) || await realpath(path) !== path) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const child = join(path, entry.name);
      if (!closureEntryAllowed(child, PLAYWRIGHT_ROOTS) || await realpath(child) !== child) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
      if (entry.isDirectory()) await visit(child);
      else if (entry.isFile()) installed.push(child);
      else throw new Error('G1_NETWORK_FILE_UNTRUSTED');
    }
  }
  for (const root of PLAYWRIGHT_ROOTS) await visit(root);
  const declared = manifest.files.map(entry => entry.path);
  if (new Set(declared).size !== declared.length
    || declared.sort().join('\n') !== installed.sort().join('\n')) throw new Error('G1_NETWORK_FREEZE_INCOMPLETE');
  for (const entry of manifest.files) {
    if (!Number.isSafeInteger(entry.size) || entry.size < 0) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
    if (!closureEntryAllowed(entry.path, PLAYWRIGHT_ROOTS)
      || !closureEntryAllowed(await realpath(entry.path), PLAYWRIGHT_ROOTS)) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
    await verifyFrozenFile(entry.path, entry.sha256);
    if ((await stat(entry.path)).size !== entry.size) throw new Error('G1_NETWORK_FILE_CHANGED');
  }
  const packages = await Promise.all(PLAYWRIGHT_ROOTS.map(root => readFile(join(root, 'package.json'), 'utf8').then(JSON.parse)));
  if (packages[0].name !== '@playwright/test' || packages[1].name !== 'playwright'
    || packages[2].name !== 'playwright-core'
    || packages[0].dependencies?.playwright !== packages[1].version
    || packages[1].dependencies?.['playwright-core'] !== packages[2].version
    || Object.keys(packages[2].dependencies ?? {}).length !== 0) throw new Error('G1_NETWORK_FREEZE_INCOMPLETE');
  return { path: manifestFile.path, sha256: FREEZE.playwrightManifestSha256, count: manifest.files.length };
}

async function verifySourceApproval() {
  if (!isAbsolute(FREEZE.sourceApprovalPath ?? '') || !isAbsolute(FREEZE.sourceApprovalSignaturePath ?? '')
    || typeof FREEZE.sourceApprovalPublicKeyPem !== 'string' || !FREEZE.sourceApprovalPublicKeyPem.includes('PUBLIC KEY')
    || FREEZE.planSha256 !== 'd6088564ff694c76ef281eec2c73d3f554b00593b6fb429ab1c1619ff8d83f04') {
    throw new Error('G1_SOURCE_APPROVAL_MISSING_OR_INVALID');
  }
  const approvalBytes = await readFile(await scopedEvidenceFile(
    FREEZE.sourceApprovalPath, GUARD_DIR, 'g1-r4-source-approval.json', true));
  const signature = await readFile(await scopedEvidenceFile(
    FREEZE.sourceApprovalSignaturePath, GUARD_DIR, 'g1-r4-source-approval.sig', true));
  const key = createPublicKey(FREEZE.sourceApprovalPublicKeyPem);
  if (key.asymmetricKeyType !== 'ed25519' || !verify(null, approvalBytes, key, signature)) {
    throw new Error('G1_SOURCE_APPROVAL_MISSING_OR_INVALID');
  }
  const approval = JSON.parse(approvalBytes);
  const probeSha256 = hash(await readFile(SELF)), planSha256 = hash(await readFile(PLAN));
  if (approval.kind !== 'H5_R4_G1_SOURCE_APPROVAL' || approval.probePath !== SELF
    || approval.probeSha256 !== probeSha256 || approval.planPath !== PLAN
    || approval.planSha256 !== FREEZE.planSha256 || planSha256 !== FREEZE.planSha256
    || approval.supervisor?.nodePath !== FREEZE.nodePath
    || approval.supervisor?.nodeSha256 !== FREEZE.nodeSha256
    || approval.supervisor?.sandboxExecPath !== SANDBOX_EXEC
    || approval.supervisor?.sandboxExecSha256 !== FREEZE.sandboxExecSha256
    || approval.supervisor?.pythonPath !== FREEZE.pythonPath
    || approval.supervisor?.pythonSha256 !== FREEZE.pythonSha256
    || approval.supervisor?.fdWrapperPath !== FD_WRAPPER
    || approval.supervisor?.fdWrapperSha256 !== FREEZE.fdWrapperSha256
    || approval.supervisor?.fdProtocolPath !== FD_PROTOCOL_SOURCE
    || approval.supervisor?.fdProtocolSha256 !== FREEZE.fdProtocolSha256
    || approval.supervisor?.pythonClosureSha256 !== FREEZE.pythonClosureSha256
    || approval.supervisor?.playwrightManifestSha256 !== FREEZE.playwrightManifestSha256) {
    throw new Error('G1_SOURCE_APPROVAL_MISSING_OR_INVALID');
  }
  return { probeSha256, planSha256, approvalSha256: hash(approvalBytes) };
}

async function requireProcessEgressGuard(fdAudit = null) {
  if (FREEZE.profileSha256 !== '9fdcca27373dfb4ab85b3bae582c767caa6b8b61d458e9746fe19ff5bc488d9a'
    || FREEZE.nodePath !== process.execPath || !hex64(FREEZE.nodeSha256)
    || !hex64(FREEZE.sandboxExecSha256) || !hex64(FREEZE.lsofSha256)
    || FREEZE.pythonPath !== '/usr/bin/python3' || !hex64(FREEZE.pythonSha256)
    || FREEZE.fdWrapperSha256 !== '4039bc68d5abb3444cc4689c9f6b65d5f4be1959d323f338727aba1348e0c07f'
    || FREEZE.fdProtocolSha256 !== '2430b894912ac8e2c69b79a445fad829f176fd7ea59fabbef1117bb77e889260'
    || !isAbsolute(FREEZE.pythonClosurePath ?? '') || !hex64(FREEZE.pythonClosureSha256)
    || !isAbsolute(FREEZE.playwrightManifestPath ?? '') || !hex64(FREEZE.playwrightManifestSha256)
    || !isAbsolute(FREEZE.p1ReceiptPath ?? '') || !hex64(FREEZE.p1ReceiptSha256)
    || !isAbsolute(FREEZE.p1QaPath ?? '') || !hex64(FREEZE.p1QaSha256)
    || !isAbsolute(FREEZE.p1bReceiptPath ?? '') || !hex64(FREEZE.p1bReceiptSha256)
    || !isAbsolute(FREEZE.p1bQaPath ?? '') || !hex64(FREEZE.p1bQaSha256)) throw new Error('G1_NETWORK_FREEZE_INCOMPLETE');
  const profile = await verifyFrozenFile(PROFILE, FREEZE.profileSha256);
  if (profile.path !== PROFILE) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
  const sandboxExec = await verifyFrozenFile(SANDBOX_EXEC, FREEZE.sandboxExecSha256);
  if (sandboxExec.path !== SANDBOX_EXEC) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
  const node = await verifyFrozenFile(FREEZE.nodePath, FREEZE.nodeSha256);
  if (node.path !== FREEZE.nodePath) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
  const python = await verifyFrozenFile(FREEZE.pythonPath, FREEZE.pythonSha256);
  if (python.path !== FREEZE.pythonPath) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
  const fdWrapper = await verifyFrozenFile(FD_WRAPPER, FREEZE.fdWrapperSha256);
  if (fdWrapper.path !== FD_WRAPPER) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
  const fdProtocol = await verifyFrozenFile(FD_PROTOCOL_SOURCE, FREEZE.fdProtocolSha256);
  if (fdProtocol.path !== FD_PROTOCOL_SOURCE) throw new Error('G1_NETWORK_FILE_UNTRUSTED');
  const pythonClosure = await verifyPythonClosure();
  const playwrightClosure = await verifyPlaywrightClosure();
  await verifyFrozenFile(LSOF, FREEZE.lsofSha256);
  const sourceApproval = await verifySourceApproval();
  const p1ReceiptBytes = await readFile(await scopedEvidenceFile(FREEZE.p1ReceiptPath, GUARD_DIR, 'p1-receipt.json'));
  const p1QaBytes = await readFile(await scopedEvidenceFile(FREEZE.p1QaPath, GUARD_DIR, 'p1-qa.json'));
  const p1bReceiptBytes = await readFile(await scopedEvidenceFile(FREEZE.p1bReceiptPath, GUARD_DIR, 'p1b-receipt.json'));
  const p1bQaBytes = await readFile(await scopedEvidenceFile(FREEZE.p1bQaPath, GUARD_DIR, 'p1b-qa.json'));
  const p1Receipt = JSON.parse(p1ReceiptBytes);
  const p1Qa = JSON.parse(p1QaBytes);
  const p1bReceipt = JSON.parse(p1bReceiptBytes);
  const p1bQa = JSON.parse(p1bQaBytes);
  if (hash(p1ReceiptBytes) !== FREEZE.p1ReceiptSha256
    || hash(p1QaBytes) !== FREEZE.p1QaSha256
    || hash(p1bReceiptBytes) !== FREEZE.p1bReceiptSha256
    || hash(p1bQaBytes) !== FREEZE.p1bQaSha256
    || p1Receipt.kind !== 'H5_R4_P1_POLICY_RECEIPT' || p1Receipt.state !== 'PASS_LOCAL_POLICY'
    || p1Receipt.profileSha256 !== FREEZE.profileSha256 || p1Receipt.allowedPort !== G1_PORT
    || p1Receipt.addressSpecificity !== true || p1Receipt.negativeAcceptCount !== 0
    || p1Receipt.cleanupComplete !== true
    || p1Qa.kind !== 'H5_R4_P1_QA' || p1Qa.verdict !== 'APPROVED'
    || p1bReceipt.kind !== 'H5_R4_P1B_FD_PEER_RECEIPT' || p1bReceipt.state !== 'PASS_LOCAL_FD_PEER'
    || p1bReceipt.profileSha256 !== FREEZE.profileSha256
    || p1bReceipt.sandboxExecSha256 !== FREEZE.sandboxExecSha256
    || p1bReceipt.fdWrapperSha256 !== FREEZE.fdWrapperSha256
    || p1bReceipt.fdProtocolSha256 !== FREEZE.fdProtocolSha256
    || p1bReceipt.pythonClosureSha256 !== FREEZE.pythonClosureSha256
    || p1bReceipt.cleanupComplete !== true || p1bQa.kind !== 'H5_R4_P1B_QA'
    || p1bQa.verdict !== 'APPROVED') throw new Error('G1_NETWORK_GUARD_UNPROVEN');
  if (fdAudit !== null && fdAudit.state !== 'PEER_ATTESTED') throw new Error('G1_FD_PEER_UNPROVEN');
  return { profile, sandboxExec, node, python, fdWrapper, fdProtocol,
    pythonClosure, playwrightClosure, sourceApproval, fdAudit };
}

function auditInheritedFds() {
  const result = spawnSync(LSOF, ['-nP', '-a', '-p', String(process.pid), '-F', 'ftn'],
    { encoding: 'utf8', timeout: 1000, env: { PATH: process.env.PATH ?? '' } });
  if (result.error || result.status !== 0) throw new Error('G1_FD_AUDIT_FAILED');
  const entries = new Map();
  let current = null;
  for (const line of result.stdout.split('\n')) {
    if (line.startsWith('f')) { const fd = Number(/^f(\d+)/.exec(line)?.[1]); current = Number.isInteger(fd) ? fd : null; if (current !== null) entries.set(current, { type: null, name: null }); }
    else if (current !== null && line.startsWith('t')) entries.get(current).type = line.slice(1);
    else if (current !== null && line.startsWith('n')) entries.get(current).name = line.slice(1);
  }
  const fds = readdirSync('/dev/fd').map(Number).filter(Number.isInteger).sort((a, b) => a - b);
  const observed = [];
  for (const fd of fds) {
    let info;
    try { info = fstatSync(fd); } catch { continue; }
    const entry = entries.get(fd);
    if (!entry || !entry.type) throw new Error('G1_FD_AUDIT_FAILED');
    const kind = info.isSocket() ? 'socket' : info.isFIFO() ? 'fifo' : info.isCharacterDevice() ? 'char' : 'other';
    if (fd <= 2 && kind !== 'char' && kind !== 'fifo') throw new Error('G1_FD_AUDIT_FAILED');
    if ((fd === 3 || fd === 4) && !(kind === 'socket' && entry.type.toLowerCase() === 'unix')) throw new Error('G1_FD_AUDIT_FAILED');
    if (fd >= 5 && (kind === 'socket' || /^(ipv4|ipv6|inet)$/i.test(entry.type))) throw new Error('G1_FD_AUDIT_FAILED');
    observed.push({ fd, kind, type: entry.type, endpointClass: fd === 3 || fd === 4 ? 'unix-type-audited' : 'non-network' });
  }
  if (!observed.some(item => item.fd === 3) || !observed.some(item => item.fd === 4)) throw new Error('G1_FD_AUDIT_FAILED');
  return { state: 'TYPE_AUDITED', fds: observed };
}

function assertPortFree() {
  const result = spawnSync(LSOF, ['-nP', '-iTCP:5297'], { encoding: 'utf8', timeout: 1000 });
  if (result.error || result.status !== 1 || result.stdout.trim()) throw new Error('G1_PORT_OCCUPIED_OR_UNKNOWN');
}

function processDescendants(rootPid) {
  const result = spawnSync('/bin/ps', ['-axo', 'pid=,ppid='], { encoding: 'utf8', timeout: 1000 });
  if (result.error || result.status !== 0) throw new Error('G1_PROCESS_INVENTORY_FAILED');
  const children = new Map();
  for (const line of result.stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s*$/.exec(line);
    if (!match) continue;
    const pid = Number(match[1]), parentPid = Number(match[2]);
    if (!children.has(parentPid)) children.set(parentPid, []);
    children.get(parentPid).push(pid);
  }
  const seen = new Set(), pending = [rootPid];
  while (pending.length) {
    for (const pid of children.get(pending.pop()) ?? []) {
      if (!seen.has(pid)) { seen.add(pid); pending.push(pid); }
    }
  }
  return [...seen].sort((a, b) => a - b);
}

function observedIdentity() {
  const readMethod = method => {
    if (typeof method !== 'string' || !/^env:[A-Z][A-Z0-9_]*$/.test(method)) throw new Error('G1_SESSION_METHOD_UNFROZEN');
    return process.env[method.slice(4)] ?? null;
  };
  return { host: hostname(), userId: userInfo().username,
    osSessionId: readMethod(FREEZE.osSessionMethod), displayId: readMethod(FREEZE.displayMethod) };
}

function requireFreeze() {
  const identity = observedIdentity();
  if (typeof FREEZE.headless !== 'boolean' || !isAbsolute(FREEZE.webkitExecutablePath ?? '')
    || !isAbsolute(FREEZE.webkitBundlePath ?? '') || !hex64(FREEZE.webkitBundleSha256)
    || !isAbsolute(FREEZE.outputPath ?? '') || FREEZE.outputPath !== resolve(FREEZE.outputPath ?? '')
    || !inside(OUTPUT_PARENT, FREEZE.outputPath)
    || resolve(FREEZE.outputPath ?? '') === OUTPUT_PARENT
    || !inside(FREEZE.webkitBundlePath, FREEZE.webkitExecutablePath)
    || Object.entries(identity).some(([key, value]) => !value || value !== FREEZE[key])) {
    throw new Error('G1_FREEZE_INCOMPLETE_OR_CHANGED');
  }
  return identity;
}

async function bundleDigest(root) {
  const paths = [];
  async function visit(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name), info = await lstat(path);
      if (info.isDirectory()) { await visit(path); continue; }
      if (!info.isFile() && !info.isSymbolicLink()) throw new Error('G1_BUNDLE_ENTRY_INVALID');
      const actual = await realpath(path);
      if (!inside(root, actual)) throw new Error('G1_BUNDLE_LINK_ESCAPE');
      const bytes = await readFile(path);
      paths.push({ path: relative(root, path), size: bytes.length, sha256: hash(bytes) });
    }
  }
  await visit(root);
  paths.sort((left, right) => left.path.localeCompare(right.path, 'en'));
  return hash(Buffer.from(JSON.stringify(paths)));
}

async function verifyBundle() {
  requireFreeze();
  const actual = await bundleDigest(FREEZE.webkitBundlePath);
  if (actual !== FREEZE.webkitBundleSha256) throw new Error('G1_WEBKIT_BUNDLE_CHANGED');
  return actual;
}

function readParentReceipt(output) {
  try {
    const stat = fstatSync(3);
    if (!stat.isSocket()) throw new Error('fd');
    const buffer = Buffer.alloc(512);
    let data = '';
    while (data.length <= 512) {
      const count = readSync(3, buffer, 0, buffer.length, null);
      if (!count) break;
      data += buffer.toString('utf8', 0, count);
    }
    if (data.length > 512 || !data.endsWith('\n')) throw new Error('receipt');
    const value = JSON.parse(data);
    if (Object.keys(value).sort().join(',') !== 'fdPeerAttestationDigest,nonce,output,parentPid,protocol,sampleDeadline'
      || value.protocol !== FD_PROTOCOL
      || value.parentPid !== process.ppid || value.output !== output || !hex64(value.nonce)
      || !hex64(value.fdPeerAttestationDigest)
      || !Number.isSafeInteger(value.sampleDeadline) || value.sampleDeadline <= Date.now()
      || value.sampleDeadline > Date.now() + SAMPLE_MS) throw new Error('receipt');
    return value;
  } catch { throw new Error('G1_SUPERVISOR_REQUIRED'); }
}

function portClosed(port) {
  return new Promise(resolveResult => {
    const socket = connect({ host: '127.0.0.1', port });
    socket.setTimeout(500, () => socket.destroy());
    socket.once('connect', () => { socket.destroy(); resolveResult(false); });
    socket.once('error', () => resolveResult(true));
    socket.once('close', hadError => { if (!hadError) resolveResult(false); });
  });
}

async function worker(output) {
  const parentReceipt = readParentReceipt(output);
  const { sampleDeadline } = parentReceipt;
  let identityBefore, bundleBefore, webkit, networkGuard;
  try {
    await verifyFrozenFile(LSOF, FREEZE.lsofSha256);
    const fdAudit = auditInheritedFds();
    const expectedDigest = protocolSha256(frameBytes(expectedAttestation(process.pid, process.ppid, FREEZE.fdWrapperSha256)));
    if (parentReceipt.fdPeerAttestationDigest !== expectedDigest) throw new Error('G1_FD_PEER_UNPROVEN');
    fdAudit.state = 'PEER_ATTESTED';
    fdAudit.digest = expectedDigest;
    networkGuard = await requireProcessEgressGuard(fdAudit);
    identityBefore = requireFreeze();
    if (output !== FREEZE.outputPath) throw new Error('G1_OUTPUT_NOT_FROZEN');
    const outputInfo = await lstat(output);
    if (!outputInfo.isDirectory() || (outputInfo.mode & 0o777) !== 0o700
      || outputInfo.uid !== process.getuid() || await realpath(output) !== output) throw new Error('G1_OUTPUT_NOT_PRIVATE');
    bundleBefore = await verifyBundle().catch(error => { throw new Error(failureCode(error, 'G1_WEBKIT_BUNDLE_READ_FAILED')); });
    ({ webkit } = await import('@playwright/test'));
    if (resolve(webkit.executablePath()) !== resolve(FREEZE.webkitExecutablePath)) throw new Error('G1_WEBKIT_EXECUTABLE_CHANGED');
  } catch (error) {
    await recordWorkerPreconditionFailure(output, error, sampleDeadline);
    process.exitCode = 1;
    return;
  }
  const sockets = new Set();
  const server = createServer((request, response) => {
    const content = request.method === 'GET' && request.url === '/original' ? ORIGINAL_HTML
      : request.method === 'GET' && request.url === '/auxiliary' ? AUXILIARY_HTML : null;
    response.writeHead(content ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    response.end(content ?? 'Not found');
  });
  server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
  let browser, context, original, auxiliary, port = null, tempDir = null, cleanup = { browserClosed: false, listenerClosed: false, portClosed: false, tempRemoved: false };
  const evidence = { kind: 'H5_R4_G1_FOCUS_PROBE', state: 'HARNESS_OR_INFRA_FAIL', mode: FREEZE.headless ? 'headless' : 'headed',
    identityBefore, bundleSha256: bundleBefore, port: null, bind: '127.0.0.1', baseline: null, underAuxiliary: null,
    returned: null, events: [], externalAttempts: 0, traceExported: false, sampleDeadline, cleanup, firstFailure: null,
    guard: networkGuard };
  const firstFailure = code => { evidence.firstFailure ??= { code }; };
  let phase = 'TEMP';
  const phaseFailures = Object.freeze({ TEMP: 'G1_TEMP_SETUP_FAILED', BIND: 'G1_BIND_FAILED',
    BROWSER_LAUNCH: 'G1_BROWSER_LAUNCH_FAILED', ROUTE: 'G1_ROUTE_FAILED',
    NAVIGATION: 'G1_NAVIGATION_FAILED', FOCUS_SAMPLE: 'G1_FOCUS_SAMPLE_FAILED' });
  let interrupted = false;
  const onTerm = () => { interrupted = true; };
  process.once('SIGTERM', onTerm);
  try {
    tempDir = await mkdtemp(join(tmpdir(), 'folego-h5-r4-g1-'));
    phase = 'BIND';
    await new Promise((yes, no) => { server.once('error', no); server.listen(G1_PORT, '127.0.0.1', () => { server.off('error', no); yes(); }); });
    const address = server.address();
    assert.ok(address && typeof address !== 'string' && address.address === '127.0.0.1' && address.port === G1_PORT);
    port = address.port; evidence.port = port;
    const origin = 'http://127.0.0.1:5297';
    if (Date.now() >= sampleDeadline) throw new Error('G1_SAMPLE_WINDOW_EXHAUSTED_DURING_SETUP');
    phase = 'BROWSER_LAUNCH';
    browser = await webkit.launch({ headless: FREEZE.headless, executablePath: FREEZE.webkitExecutablePath });
    context = await browser.newContext({ viewport: { width: 390, height: 1000 }, serviceWorkers: 'block' });
    phase = 'ROUTE';
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      evidence.externalAttempts += 1;
      return route.abort('blockedbyclient');
    });
    original = await context.newPage();
    auxiliary = await context.newPage();
    phase = 'NAVIGATION';
    const first = await original.goto(origin + '/original');
    const second = await auxiliary.goto(origin + '/auxiliary');
    assert.equal(first?.status(), 200); assert.equal(second?.status(), 200);
    phase = 'FOCUS_SAMPLE';
    await original.bringToFront();
    await original.evaluate(() => {
      const documentRef = document, timeOrigin = performance.timeOrigin, events = [];
      const capture = event => events.push({ type: event.type, trusted: event.isTrusted, visibility: document.visibilityState,
        focus: document.hasFocus(), eventTime: performance.timeOrigin + event.timeStamp });
      window.addEventListener('focus', capture);
      document.addEventListener('visibilitychange', capture);
      window.__g1Read = () => ({ sameDocument: document === documentRef, timeOrigin, visibility: document.visibilityState,
        focus: document.hasFocus(), events: events.slice(0, 64) });
    });
    const read = () => original.evaluate(() => window.__g1Read());
    evidence.baseline = await read();
    await auxiliary.bringToFront();
    evidence.underAuxiliary = await read();
    evidence.auxiliaryFocused = await auxiliary.evaluate(() => document.hasFocus());
    const eventsBeforeReturn = evidence.underAuxiliary.events.length;
    if (Date.now() >= sampleDeadline) throw new Error('G1_SAMPLE_WINDOW_EXHAUSTED_DURING_SETUP');
    await original.bringToFront();
    let validSamples = 0;
    while (!interrupted && Date.now() < sampleDeadline) {
      evidence.returned = await read();
      evidence.events = evidence.returned.events;
      const withinDeadline = Date.now() < sampleDeadline;
      if (withinDeadline) validSamples += 1;
      if (!interrupted && withinDeadline && evidence.returned.sameDocument && evidence.returned.timeOrigin === evidence.baseline.timeOrigin
        && evidence.baseline.focus && !evidence.underAuxiliary.focus && evidence.auxiliaryFocused && evidence.returned.focus
        && evidence.returned.visibility === 'visible'
        && evidence.events.slice(eventsBeforeReturn).some(event => event.trusted && event.focus && event.visibility === 'visible'
          && (event.type === 'focus' || event.type === 'visibilitychange'))) {
        evidence.state = 'FOCUS_NATIVE_CONFIRMED'; break;
      }
      await new Promise(done => setTimeout(done, 100));
    }
    if (evidence.state !== 'FOCUS_NATIVE_CONFIRMED') {
      evidence.state = validSamples > 0 ? 'ENV_FOCUS_UNAVAILABLE' : 'HARNESS_OR_INFRA_FAIL';
      if (validSamples === 0) firstFailure('G1_NO_VALID_SAMPLE');
    }
  } catch (error) { evidence.state = 'HARNESS_OR_INFRA_FAIL'; firstFailure(failureCode(error, phaseFailures[phase])); }
  finally {
    evidence.sampleEndedAt = new Date().toISOString();
    try { writeSync(4, 'SAMPLE_ENDED\n'); } catch { evidence.state = 'HARNESS_OR_INFRA_FAIL'; firstFailure('G1_SAMPLE_ACK_FAILED'); }
    process.off('SIGTERM', onTerm);
    try { await auxiliary?.close(); await original?.close(); await context?.close(); await browser?.close(); cleanup.browserClosed = true; } catch { firstFailure('G1_BROWSER_CLEANUP_FAILED'); }
    try { for (const socket of sockets) socket.destroy(); if (server.listening) await new Promise(done => server.close(() => done())); cleanup.listenerClosed = true; } catch { firstFailure('G1_LISTENER_CLEANUP_FAILED'); }
    if (port !== null) { cleanup.portClosed = await portClosed(port); if (!cleanup.portClosed) firstFailure('G1_PORT_STILL_OPEN'); }
    if (tempDir) { try { await rm(tempDir, { recursive: true, force: true }); cleanup.tempRemoved = true; } catch { firstFailure('G1_TEMP_CLEANUP_FAILED'); } }
    try { evidence.identityAfter = requireFreeze(); }
    catch (error) { evidence.state = 'HARNESS_OR_INFRA_FAIL'; firstFailure(failureCode(error, 'G1_POSTCHECK_FAILED')); }
    try { evidence.bundleSha256After = await verifyBundle(); }
    catch (error) { evidence.state = 'HARNESS_OR_INFRA_FAIL'; firstFailure(failureCode(error, 'G1_WEBKIT_BUNDLE_READ_FAILED')); }
    try { evidence.guardAfter = await requireProcessEgressGuard(networkGuard.fdAudit); }
    catch { evidence.state = 'HARNESS_OR_INFRA_FAIL'; firstFailure('G1_NETWORK_GUARD_UNPROVEN'); }
    if (interrupted) firstFailure('G1_SUPERVISOR_INTERRUPTED');
    if (evidence.externalAttempts !== 0) firstFailure('G1_EXTERNAL_ATTEMPT');
    if (!Object.values(cleanup).every(Boolean)) firstFailure('G1_CLEANUP_INCOMPLETE');
    if (evidence.firstFailure) evidence.state = 'HARNESS_OR_INFRA_FAIL';
    await writeFile(join(output, 'probe.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
  }
  process.exitCode = evidence.state === 'FOCUS_NATIVE_CONFIRMED' ? 0 : 1;
}

function exitBefore(exitPromise, deadline) {
  return new Promise(done => {
    const timer = setTimeout(() => done({ code: null, signal: 'EXIT_DEADLINE' }),
      Math.max(0, deadline - Date.now()));
    exitPromise.then(result => { clearTimeout(timer); done(result); });
  });
}

async function supervisor() {
  const startedAt = new Date().toISOString();
  try {
    await requireProcessEgressGuard();
    requireFreeze();
    await verifyBundle();
    assertPortFree();
  } catch (error) {
    await recordPreconditionRejection(error, startedAt);
    process.exitCode = 1;
    return;
  }
  const output = FREEZE.outputPath;
  await mkdir(OUTPUT_PARENT, { recursive: true });
  await mkdir(output, { mode: 0o700 });
  const spawnedAt = Date.now(), sampleDeadline = spawnedAt + SAMPLE_MS, overallDeadline = sampleDeadline + CLEANUP_MS;
  const childArgs = ['-f', PROFILE, FREEZE.pythonPath, '-I', '-S', FD_WRAPPER,
    '--parent-pid', String(process.pid), '--exec-node', FREEZE.nodePath, SELF, '--child', output];
  const child = spawn(SANDBOX_EXEC, childArgs, {
    cwd: PACKAGE, detached: true, shell: false, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
    env: Object.fromEntries(['PATH', 'TMPDIR', 'LANG', FREEZE.osSessionMethod.slice(4), FREEZE.displayMethod.slice(4)]
      .filter(Boolean).map(key => [key, process.env[key] ?? ''])),
  });
  const exitPromise = new Promise(done => {
    child.once('error', () => done({ code: null, signal: 'SPAWN_ERROR' }));
    child.once('exit', (code, signal) => done({ code, signal }));
  });
  const frames = child.stdio[4] ? frameReader(child.stdio[4], 2) : null;
  let fdAttestation = null, frameFailure = null, sampleAck = false;
  let timedOut = false;
  const signals = [];
  const seenDescendants = new Set();
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const state = () => ({ processTreeGone: !alive(-child.pid), survivingDescendants: [...seenDescendants].filter(alive).sort((a, b) => a - b) });
  const stop = signal => {
    const targets = [-child.pid, ...state().survivingDescendants];
    for (const pid of targets) {
      try { process.kill(pid, signal); signals.push({ signal, pid, delivered: true, at: new Date().toISOString() }); }
      catch { signals.push({ signal, pid, delivered: false, at: new Date().toISOString() }); }
    }
  };
  let inventoryFailed = false;
  const inventory = () => {
    try { for (const pid of processDescendants(child.pid)) seenDescendants.add(pid); }
    catch { inventoryFailed = true; }
  };
  inventory();
  const inventoryTimer = setInterval(inventory, 1000);
  const attestDeadline = Math.min(sampleDeadline, spawnedAt + 5_000);
  try {
    if (!frames || !child.stdio[3] || !child.pid) throw new Error('FD_FRAME_INVALID');
    const raw = await frames.next(attestDeadline);
    fdAttestation = validateAttestation(raw, child.pid, process.pid, FREEZE.fdWrapperSha256);
    const receipt = { protocol: FD_PROTOCOL, nonce: randomBytes(32).toString('hex'), parentPid: process.pid,
      output, sampleDeadline, fdPeerAttestationDigest: fdAttestation.digest };
    child.stdio[3].end(JSON.stringify(receipt) + '\n');
    frames.next(overallDeadline).then(rawAck => {
      if (rawAck.equals(Buffer.from('SAMPLE_ENDED\n'))) sampleAck = true;
      else frameFailure = 'G1_FD_FRAME_INVALID';
    }, () => { frameFailure = 'G1_FD_FRAME_INVALID'; });
  } catch {
    frameFailure = 'G1_FD_FRAME_INVALID';
    child.stdio[3]?.destroy();
    stop('SIGTERM');
  }
  const sampleWatchdog = setTimeout(() => {
    if (!sampleAck) { timedOut = true; stop('SIGTERM'); }
  }, Math.max(0, sampleDeadline + SAMPLE_ACK_GRACE_MS - Date.now()));
  const cleanupWatchdog = setTimeout(() => {
    timedOut = true; stop('SIGKILL');
    try { writeFileSync(join(output, 'hard-deadline.json'), JSON.stringify({ kind: 'H5_R4_G1_HARD_DEADLINE',
      firstFailure: { code: 'G1_CLEANUP_INCOMPLETE' }, rootPid: process.pid, childPid: child.pid,
      sampleDeadline, overallDeadline, at: new Date().toISOString(), signals }) + '\n', { mode: 0o600, flag: 'wx' }); }
    catch { /* Failure remains NO-GO even if storage fails. */ }
    process.exit(1);
  }, Math.max(0, overallDeadline - Date.now()));
  const exitDeadline = frameFailure ? Math.min(Date.now() + CLEANUP_MS, overallDeadline) : overallDeadline;
  const exit = await exitBefore(exitPromise, exitDeadline);
  if (exit.signal === 'EXIT_DEADLINE') { timedOut = true; stop('SIGKILL'); }
  clearTimeout(sampleWatchdog); clearInterval(inventoryTimer);
  const afterChildExit = state();
  const survivorsObserved = !afterChildExit.processTreeGone || afterChildExit.survivingDescendants.length > 0;
  const cleanupDeadline = Math.min(Date.now() + CLEANUP_MS, overallDeadline);
  if (survivorsObserved) {
    stop(Date.now() >= cleanupDeadline ? 'SIGKILL' : 'SIGTERM');
    while (Date.now() < cleanupDeadline) {
      await new Promise(done => setTimeout(done, 250));
      const current = state();
      if (current.processTreeGone && current.survivingDescendants.length === 0) break;
      stop('SIGKILL');
    }
  }
  const ackDrainMs = Math.max(0, Math.min(SAMPLE_ACK_GRACE_MS, overallDeadline - Date.now()));
  if (!child.stdio[4].readableEnded && ackDrainMs > 0) {
    await new Promise(done => {
      const timer = setTimeout(done, ackDrainMs);
      child.stdio[4].once('end', () => { clearTimeout(timer); done(); });
      child.stdio[4].once('error', () => { clearTimeout(timer); done(); });
    });
  }
  const afterCleanup = state();
  const processTreeGone = afterCleanup.processTreeGone;
  const descendantsGone = afterCleanup.survivingDescendants.length === 0;
  let portReleased = false;
  try { assertPortFree(); portReleased = true; } catch { portReleased = false; }
  let firstFailure = frameFailure ? { code: 'G1_FD_FRAME_INVALID' } : null;
  try {
    const workerEvidence = JSON.parse(await readFile(join(output, 'probe.json'), 'utf8'));
    const code = workerEvidence.firstFailure?.code;
    if (FAILURE_CODES.has(code)) firstFailure ??= { code };
    else if (exit.code !== 0 && workerEvidence.state !== 'ENV_FOCUS_UNAVAILABLE') firstFailure ??= { code: 'G1_WORKER_FAILURE_UNCLASSIFIED' };
  } catch { firstFailure ??= { code: 'G1_WORKER_EVIDENCE_MISSING' }; }
  let guardAfter = null;
  try { guardAfter = await requireProcessEgressGuard(); }
  catch { firstFailure ??= { code: 'G1_NETWORK_GUARD_UNPROVEN' }; }
  const receipt = { kind: 'H5_R4_G1_SUPERVISOR', rootPid: process.pid, childPid: child.pid, exit, timedOut,
    startedAt, finishedAt: new Date().toISOString(), command: { executable: SANDBOX_EXEC,
      argv: childArgs, cwd: PACKAGE },
    descendantPids: [...seenDescendants].sort((a, b) => a - b), descendantsGone, inventoryFailed,
    afterChildExit, afterCleanup, survivorsObserved, signals, sampleEndAcknowledged: sampleAck,
    fdAttestation, fdFrames: frames?.status() ?? null, frameFailure, firstFailure,
    guardAfter,
    processTreeGone, portReleased, profileSha256: FREEZE.profileSha256, nodeSha256: FREEZE.nodeSha256,
    sandboxExecSha256: FREEZE.sandboxExecSha256, pythonSha256: FREEZE.pythonSha256,
    fdWrapperSha256: FREEZE.fdWrapperSha256, sampleDeadline, overallDeadline, maxSampleMs: SAMPLE_MS, sampleAckGraceMs: SAMPLE_ACK_GRACE_MS,
    maxCleanupMs: CLEANUP_MS, retries: 0, traceExported: false,
    planSha256: hash(await readFile(PLAN)), probeSha256: hash(await readFile(SELF)) };
  await writeFile(join(output, 'supervisor.json'), JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 });
  clearTimeout(cleanupWatchdog);
  if (exit.code !== 0 || timedOut || !fdAttestation || !sampleAck || frameFailure || firstFailure || !guardAfter
    || !child.stdio[4]?.readableEnded
    || frames?.status().count !== 2 || frames?.status().pendingBytes !== 0 || frames?.status().failed
    || survivorsObserved || !processTreeGone || !descendantsGone || !portReleased || inventoryFailed) process.exitCode = 1;
}

const args = process.argv.slice(2);
if (resolve(process.argv[1] ?? '') === SELF) {
  if (args.length === 1 && args[0] === '--probe') supervisor().catch(() => { process.stderr.write('G1_PROBE_BLOCKED_OR_FAILED\n'); process.exitCode = 1; });
  else if (args.length === 2 && args[0] === '--child' && isAbsolute(args[1])) worker(args[1]).catch(() => { process.stderr.write('G1_WORKER_FAILED\n'); process.exitCode = 1; });
  else { process.stderr.write('G1_ARGUMENT_INVALID\n'); process.exitCode = 2; }
}
