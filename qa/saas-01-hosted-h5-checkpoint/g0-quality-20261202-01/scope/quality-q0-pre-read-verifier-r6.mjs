import { createHash, createPublicKey, verify } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const SCOPE = dirname(SELF);
const ROOT = '/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/folego';
const COPY_ROOT = '/Users/pedroaugusto/Documents/Pedro/PedroHub/apps/.folego-h5-g0-quality-r2-20261202-01';
const UNION = join(SCOPE, 'quality-isolated-union-r4.json');
const GATE_B_NAMES = join(SCOPE, 'gate-b-name-candidates-R5.json');
const COPIER = join(SCOPE, 'quality-q0-copy-r6.py');
const SUPERVISOR = join(SCOPE, 'quality-q0-supervisor-r6.py');
const SELECTION = join(SCOPE, 'test-selection-candidate-R5.json');
const PLAN = join(ROOT, 'qa/SAAS-01-AC10-H5-G0-QUALITY-ISOLATION-ADDENDUM-R2-2026-12-02.md');
const UNION_SHA256 = 'a0c459f90591af9a05de0d6b8e8831ae6b78aa9bb7850f23612fac37a120d0a4';
const GATE_B_NAMES_SHA256 = '822e932fb7d9c141fdca3c9b4a1b24812a6a2d97c8abebfb8afc334779669688';
const SELECTION_SHA256 = '5041684f9c14c0e492b37519b44c1583a24ee33e1247d117fe100edf630105c0';
const PLAN_SHA256 = '7e568f970870759ec3a864a61ac11d97bf0449ef270568e49620cd8ddfab8ced';
const HEX64 = /^[0-9a-f]{64}$/;
const PROCESS_ENTRY_T0_NS = process.hrtime.bigint();
const sha256 = value => createHash('sha256').update(value).digest('hex');
const signatureProofs = new WeakSet();
const roleProofs = new WeakSet();

// These must be filled only by a fresh reviewed source after original-owner and
// QA key attribution. All-null pins make direct use refuse before file reads.
const OPERATIONAL_PIN = Object.freeze({
  ownerPublicKeyPem: null, qaPublicKeyPem: null,
  decisionPath: null, ownerSignaturePath: null, qaSignaturePath: null,
  scopeQaPath: null, scopeQaSha256: null, copierSha256: null,
  supervisorSha256: null, selectionSha256: null,
  evidenceRoot: null,
});

function exactKeys(value, fields) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join(',') === [...fields].sort().join(',');
}

function verifiedEd25519(bytes, signature, pem) {
  if (!Buffer.isBuffer(signature) || signature.length !== 64 ||
      typeof pem !== 'string') return false;
  const key = createPublicKey(pem);
  return key.asymmetricKeyType === 'ed25519' && verify(null, bytes, key, signature);
}

function distinctTrustedKeys(ownerPem, qaPem) {
  if (typeof ownerPem !== 'string' || typeof qaPem !== 'string') return false;
  const owner = createPublicKey(ownerPem);
  const qa = createPublicKey(qaPem);
  return owner.asymmetricKeyType === 'ed25519' && qa.asymmetricKeyType === 'ed25519'
    && !owner.export({ type: 'spki', format: 'der' }).equals(
      qa.export({ type: 'spki', format: 'der' }));
}

const DECISION_FIELDS = [
  'kind', 'phase', 'attemptId', 'singleInvocation', 'zeroRetry', 'actions',
  'sourceRoot', 'copyRoot', 'evidenceRoot',
  'unionPath', 'unionSha256', 'gateBNamesPath', 'gateBNamesSha256',
  'selectionPath', 'selectionSha256', 'planPath', 'planSha256',
  'scopeQaPath', 'scopeQaSha256', 'copierPath', 'copierSha256',
  'supervisorPath', 'supervisorSha256', 'verifierPath', 'verifierSha256',
  'maxPreparationSeconds', 'maxCleanupSeconds', 'maxIncrementalBytes',
  'minimumFreeBytes',
];

export function verifyPreReadEnvelope({ decisionBytes, ownerSignature,
  qaSignature, ownerPublicKeyPem, qaPublicKeyPem }) {
  const t0MonotonicNs = PROCESS_ENTRY_T0_NS.toString();
  if (!Buffer.isBuffer(decisionBytes) || decisionBytes.length < 2 ||
      decisionBytes.length > 65536 ||
      !distinctTrustedKeys(ownerPublicKeyPem, qaPublicKeyPem) ||
      !verifiedEd25519(decisionBytes, ownerSignature, ownerPublicKeyPem) ||
      !verifiedEd25519(decisionBytes, qaSignature, qaPublicKeyPem)) {
    throw new Error('Q0_R6_SIGNATURE_OR_INPUT_INVALID');
  }
  const decision = JSON.parse(decisionBytes.toString('utf8'));
  if (!exactKeys(decision, DECISION_FIELDS) ||
      decision.kind !== 'H5_Q0_R6_OWNER_QA_DECISION' || decision.phase !== 'Q0_COPY_ONLY' ||
      !HEX64.test(decision.attemptId ?? '') || decision.singleInvocation !== true ||
      decision.zeroRetry !== true || !Array.isArray(decision.actions) ||
      decision.actions.length !== 1 || decision.actions[0] !== 'READ_HASH_COPY_LITERAL_UNION' ||
      decision.maxPreparationSeconds !== 1800 || decision.maxCleanupSeconds !== 300 ||
      decision.maxIncrementalBytes !== 2 * 1024 ** 3 ||
      decision.minimumFreeBytes !== 6 * 1024 ** 3) {
    throw new Error('Q0_R6_DECISION_SCHEMA_INVALID');
  }
  const fixed = {
    sourceRoot: ROOT, copyRoot: COPY_ROOT,
    unionPath: UNION, gateBNamesPath: GATE_B_NAMES,
    selectionPath: SELECTION, planPath: PLAN,
    copierPath: COPIER, supervisorPath: SUPERVISOR, verifierPath: SELF,
    unionSha256: UNION_SHA256, gateBNamesSha256: GATE_B_NAMES_SHA256,
    selectionSha256: SELECTION_SHA256, planSha256: PLAN_SHA256,
  };
  for (const [key, value] of Object.entries(fixed)) {
    if (decision[key] !== value) throw new Error(`Q0_R6_DECISION_${key}_MISMATCH`);
  }
  for (const [key, value] of Object.entries(decision)) {
    if (key.endsWith('Sha256') && !HEX64.test(value ?? '')) {
      throw new Error('Q0_R6_HASH_MISSING');
    }
  }
  if (decision.evidenceRoot !== resolve(decision.evidenceRoot) ||
      decision.evidenceRoot === ROOT || decision.evidenceRoot === COPY_ROOT ||
      decision.evidenceRoot.startsWith(ROOT + sep)) {
    throw new Error('Q0_R6_EVIDENCE_ROOT_INVALID');
  }
  if (typeof decision.scopeQaPath !== 'string' ||
      !decision.scopeQaPath.startsWith(join(ROOT, 'qa') + sep) ||
      !decision.scopeQaPath.split(sep).at(-1).startsWith('SAAS-01-AC10-H5-G0-Q0-') ||
      decision.scopeQaPath.includes('saas-01-worker-sink-checkpoint') ||
      decision.scopeQaPath !== resolve(decision.scopeQaPath)) {
    throw new Error('Q0_R6_SCOPE_QA_PATH_INVALID');
  }
  Object.freeze(decision.actions);
  Object.freeze(decision);
  const proof = Object.freeze({ decision, decisionSha256: sha256(decisionBytes),
    t0MonotonicNs });
  signatureProofs.add(proof);
  return proof;
}

async function hashSafeRole(path, expectedSha256) {
  if (typeof path !== 'string' || path !== resolve(path) ||
      path.includes('saas-01-worker-sink-checkpoint') ||
      /(?:^|[/\\])(?:\.env|\.dev\.vars|credentials|secrets|auth-profile|session|token)(?:[/\\.]|$)/i.test(path) ||
      await realpath(path) !== path) {
    throw new Error('Q0_R6_ROLE_PATH_UNSAFE');
  }
  const before = await lstat(path);
  if (!before.isFile() || before.uid !== process.getuid() ||
      (before.mode & 0o022) !== 0 || before.size > 16 * 1024 * 1024) {
    throw new Error('Q0_R6_ROLE_FILE_UNSAFE');
  }
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const held = await file.stat();
    const after = await lstat(path);
    const same = other => other.dev === before.dev && other.ino === before.ino
      && other.size === before.size && other.mtimeMs === before.mtimeMs;
    if (!same(held) || !same(after) || await realpath(path) !== path) {
      throw new Error('Q0_R6_ROLE_CHANGED_BEFORE_READ');
    }
    const raw = await file.readFile();
    if (sha256(raw) !== expectedSha256) throw new Error('Q0_R6_ROLE_HASH_MISMATCH');
    return raw;
  } finally { await file.close(); }
}

export function requirePositiveQa(qaRaw, d) {
  let qa;
  try { qa = JSON.parse(qaRaw.toString('utf8')); }
  catch { throw new Error('Q0_R6_POSITIVE_QA_REQUIRED'); }
  const fields = ['schema', 'verdict', 'unionSha256', 'gateBNamesSha256',
    'selectionSha256', 'planSha256', 'copierSha256', 'supervisorSha256',
    'verifierSha256'];
  if (!exactKeys(qa, fields) || qa.schema !== 'folego-h5-q0-r6-positive-qa-v1' ||
      qa.verdict !== 'GO_QUALITY_SCOPE' || qa.unionSha256 !== d.unionSha256 ||
      qa.gateBNamesSha256 !== d.gateBNamesSha256 ||
      qa.selectionSha256 !== d.selectionSha256 ||
      qa.planSha256 !== d.planSha256 || qa.copierSha256 !== d.copierSha256 ||
      qa.supervisorSha256 !== d.supervisorSha256 ||
      qa.verifierSha256 !== d.verifierSha256) {
    throw new Error('Q0_R6_POSITIVE_QA_REQUIRED');
  }
  return qa;
}

export async function verifyBoundRoles(proof) {
  if (!proof || !signatureProofs.has(proof) || !proof.decision ||
      !HEX64.test(proof.decisionSha256 ?? '')) {
    throw new Error('Q0_R6_PROOF_INVALID');
  }
  const d = proof.decision;
  const roles = [
    [d.unionPath, d.unionSha256], [d.gateBNamesPath, d.gateBNamesSha256],
    [d.selectionPath, d.selectionSha256], [d.planPath, d.planSha256],
    [d.scopeQaPath, d.scopeQaSha256], [d.copierPath, d.copierSha256],
    [d.supervisorPath, d.supervisorSha256], [d.verifierPath, d.verifierSha256],
  ];
  let qaRaw;
  for (const [path, digest] of roles) {
    const raw = await hashSafeRole(path, digest);
    if (path === d.scopeQaPath) qaRaw = raw;
  }
  requirePositiveQa(qaRaw, d);
  roleProofs.add(proof);
  return proof;
}

export function canonicalJcsSubset(value) {
  if (value === null || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isSafeInteger(value)) return JSON.stringify(value);
  if (typeof value === 'string' && /^[\x20-\x7e]*$/.test(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJcsSubset).join(',')}]`;
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const keys = Object.keys(value).sort();
    if (keys.some(key => !/^[\x20-\x7e]+$/.test(key))) {
      throw new Error('Q0_R6_JCS_KEY_INVALID');
    }
    return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalJcsSubset(value[key])}`).join(',')}}`;
  }
  throw new Error('Q0_R6_JCS_VALUE_INVALID');
}

export async function writeCanonicalArmed(evidenceRoot, armed) {
  if (!armed || armed.evidenceRoot !== evidenceRoot ||
      evidenceRoot !== resolve(evidenceRoot) ||
      await realpath(evidenceRoot) !== evidenceRoot) {
    throw new Error('Q0_R6_ARMED_ROOT_ALIAS');
  }
  const info = await lstat(evidenceRoot);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o777) !== 0o700) {
    throw new Error('Q0_R6_ARMED_ROOT_NOT_PRIVATE');
  }
  const raw = Buffer.from(canonicalJcsSubset(armed), 'utf8');
  const path = join(evidenceRoot, 'armed-r6.json');
  const file = await open(path, constants.O_WRONLY | constants.O_CREAT |
    constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    let offset = 0;
    while (offset < raw.length) {
      const { bytesWritten } = await file.write(raw, offset, raw.length - offset, offset);
      if (bytesWritten <= 0) throw new Error('Q0_R6_ARMED_SHORT_WRITE');
      offset += bytesWritten;
    }
    await file.sync();
  }
  finally { await file.close(); }
  const directory = await open(evidenceRoot, constants.O_RDONLY | constants.O_DIRECTORY);
  try { await directory.sync(); }
  finally { await directory.close(); }
  const readback = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const actualInfo = await readback.stat();
    if (!actualInfo.isFile() || actualInfo.uid !== process.getuid() ||
        (actualInfo.mode & 0o777) !== 0o600 || actualInfo.size !== raw.length) {
      throw new Error('Q0_R6_ARMED_READBACK_PROPERTIES');
    }
    const actual = await readback.readFile();
    if (!actual.equals(raw) || sha256(actual) !== sha256(raw)) {
      throw new Error('Q0_R6_ARMED_READBACK_MISMATCH');
    }
  } finally { await readback.close(); }
  return { path, sha256: sha256(raw), bytes: raw.length };
}

export async function armAfterVerified(proof, evidenceRoot) {
  if (!roleProofs.has(proof)) throw new Error('Q0_R6_ROLES_NOT_VERIFIED');
  const { decision, decisionSha256, t0MonotonicNs } = proof;
  if (evidenceRoot !== decision.evidenceRoot) {
    throw new Error('Q0_R6_ARMED_DECISION_ROOT_MISMATCH');
  }
  const elapsedNs = process.hrtime.bigint() - BigInt(t0MonotonicNs);
  if (elapsedNs < 0n || elapsedNs >= BigInt(decision.maxPreparationSeconds) * 1000000000n) {
    throw new Error('Q0_R6_PRE_ARM_BUDGET_EXCEEDED');
  }
  const armed = { kind: 'H5_Q0_R6_ARMED', attemptId: decision.attemptId,
    decisionSha256, t0MonotonicNs,
    budget: { preparationSeconds: decision.maxPreparationSeconds,
      cleanupSeconds: decision.maxCleanupSeconds,
      maxIncrementalBytes: decision.maxIncrementalBytes,
      minimumFreeBytes: decision.minimumFreeBytes },
    sourceRoot: decision.sourceRoot, copyRoot: decision.copyRoot,
    evidenceRoot, unionSha256: decision.unionSha256,
    gateBNamesSha256: decision.gateBNamesSha256,
    declaredOutputs: [decision.copyRoot, join(evidenceRoot, 'terminal-r6.json')],
    preimageObserved: false, spawnStarted: false, zeroRetry: true };
  const receipt = await writeCanonicalArmed(evidenceRoot, armed);
  const remainingNs = BigInt(decision.maxPreparationSeconds) * 1000000000n -
    (process.hrtime.bigint() - BigInt(t0MonotonicNs));
  if (remainingNs <= 0n) throw new Error('Q0_R6_POST_ARM_BUDGET_EXCEEDED');
  return { ...receipt, handoff: Object.freeze({
    attemptId: decision.attemptId, decisionSha256,
    armedReceiptSha256: receipt.sha256, t0MonotonicNs,
    remainingBudgetNs: remainingNs.toString(),
    unionSha256: decision.unionSha256, copyRoot: decision.copyRoot,
  }) };
}

export function operationallyFrozen() {
  if (Object.values(OPERATIONAL_PIN).some(value => value === null)) {
    throw new Error('Q0_R6_OWNER_QA_AUTHORITY_UNFROZEN');
  }
  throw new Error('Q0_R6_OPERATIONAL_DISPATCH_NOT_IMPLEMENTED');
}

if (resolve(process.argv[1] ?? '') === SELF) {
  try { operationallyFrozen(); }
  catch { process.stderr.write('Q0_R6_VERIFIER_NO_GO\n'); process.exitCode = 2; }
}
