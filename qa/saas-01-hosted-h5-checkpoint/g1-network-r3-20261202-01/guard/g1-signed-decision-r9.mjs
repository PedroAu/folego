import { createHash, createPublicKey, verify } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const GUARD = dirname(fileURLToPath(import.meta.url));
const QA = resolve(GUARD, '../../..');
const ROOTS = Object.freeze([QA, dirname(process.execPath),
  '/usr/bin', '/usr/sbin', '/usr/lib', '/System', '/Library']);
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const hex64 = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const forbiddenComponent = component => /(^|[-_.])(auth|oauth|authorization|identity|secret|secrets|credential|credentials|session|token)(?=[-_.]|$)/i
  .test(component) || /^\.env/i.test(component) || /^\.dev\.vars/i.test(component);
const forbiddenComponents = path => path.split(sep).some(forbiddenComponent);
// Apply lexical refusals before realpath, stat, readFile or SHA. Gate B's real
// checkpoint name has no literal "gate-b" segment.
export const safePath = path => isAbsolute(path ?? '') && path === resolve(path)
  && ROOTS.some(root => path === root || path.startsWith(root + sep))
  && !path.toLowerCase().includes(`${sep}saas-01-worker-sink-checkpoint`)
  && !/gate[-_ ]?b/i.test(path)
  && !/(^|\/)(\.env[^/]*|\.dev\.vars[^/]*|auth|oauth|authorization|identity|secret|secrets|credential|credentials|session)(\/|$)/i.test(path)
  && !/(^|\/)(attempt[-_ ]?5|gc-readiness)[^/]*(\/|$)/i.test(path)
  && !forbiddenComponents(path);

export async function frozenRegular(path, expectedSha256, { privateFile = false } = {}) {
  if (!safePath(path) || !hex64(expectedSha256) || await realpath(path) !== path) {
    throw new Error('G1_R9_FROZEN_PATH_INVALID');
  }
  const info = await lstat(path);
  if (!info.isFile() || (info.mode & 0o022) !== 0
    || ![0, process.getuid()].includes(info.uid)
    || (privateFile && ((info.mode & 0o777) !== 0o600 || info.uid !== process.getuid()))
    || info.size > (privateFile ? 65536 : 256 * 1024 * 1024)) throw new Error('G1_R9_FROZEN_METADATA_INVALID');
  const bytes = await readFile(path);
  if (sha256(bytes) !== expectedSha256) throw new Error('G1_R9_FROZEN_BYTES_CHANGED');
  return bytes;
}

export async function signedDecision(pin, { gate, verifierPath, executorPath, supervisorPath }) {
  // All pin values are part of the reviewed source. argv/env cannot choose them.
  // decisionSha256 may stay null: the signed decision contains the verifier's
  // SHA, so embedding the decision SHA in verifier source would form a cycle.
  if (!['P1', 'P1b'].includes(gate) || !safePath(verifierPath)
    || !safePath(executorPath) || !safePath(supervisorPath)
    || !safePath(pin.decisionPath) || !safePath(pin.signaturePath)
    || dirname(pin.decisionPath) !== GUARD
    || dirname(pin.signaturePath) !== GUARD
    || pin.decisionPath !== join(GUARD, `g1-r9-${gate.toLowerCase()}-owner-decision.json`)
    || pin.signaturePath !== join(GUARD, `g1-r9-${gate.toLowerCase()}-owner-decision.sig`)
    || (pin.decisionSha256 !== null && !hex64(pin.decisionSha256))
    || !hex64(pin.signedDecisionSourceSha256)
    || typeof pin.publicKeyPem !== 'string' || !pin.publicKeyPem.includes('BEGIN PUBLIC KEY')) {
    throw new Error('G1_R9_DECISION_UNFROZEN');
  }
  if (await realpath(pin.decisionPath) !== pin.decisionPath) throw new Error('G1_R9_DECISION_PATH_INVALID');
  const decisionInfo = await lstat(pin.decisionPath);
  if (!decisionInfo.isFile() || decisionInfo.uid !== process.getuid()
    || (decisionInfo.mode & 0o777) !== 0o600 || decisionInfo.size < 2
    || decisionInfo.size > 65536) throw new Error('G1_R9_DECISION_METADATA_INVALID');
  const bytes = await readFile(pin.decisionPath);
  if (pin.decisionSha256 !== null && sha256(bytes) !== pin.decisionSha256) {
    throw new Error('G1_R9_DECISION_CHANGED');
  }
  const signature = await readFile(pin.signaturePath);
  const signatureInfo = await lstat(pin.signaturePath);
  if (await realpath(pin.signaturePath) !== pin.signaturePath
    || !signatureInfo.isFile() || (signatureInfo.mode & 0o777) !== 0o600
    || signatureInfo.uid !== process.getuid() || signature.length !== 64) {
    throw new Error('G1_R9_SIGNATURE_METADATA_INVALID');
  }
  const key = createPublicKey(pin.publicKeyPem);
  if (key.asymmetricKeyType !== 'ed25519' || !verify(null, bytes, key, signature)) {
    throw new Error('G1_R9_OWNER_SIGNATURE_INVALID');
  }
  const decision = JSON.parse(bytes.toString('utf8'));
  if (decision.kind !== 'H5_R9_OWNER_DECISION' || decision.gate !== gate
    || decision.singleInvocation !== true || decision.zeroRetry !== true
    || decision.verifierPath !== verifierPath || decision.executorPath !== executorPath
    || decision.supervisorPath !== supervisorPath
    || decision.signedDecisionSourceSha256 !== pin.signedDecisionSourceSha256
    || !hex64(decision.verifierSha256) || !hex64(decision.executorSha256)
    || !hex64(decision.supervisorSha256) || !hex64(decision.preSpawnLinkSha256)
    || !hex64(decision.decisionId) || !safePath(decision.outputPath)
    || !safePath(decision.preSpawnPath)
    || decision.outputPath !== join(GUARD, `${gate.toLowerCase()}-r9-${decision.decisionId}`)
    || dirname(decision.preSpawnPath) !== join(GUARD, `${gate.toLowerCase()}-r9-${decision.decisionId}-pre`)
    || !decision.outputPath.startsWith(GUARD + sep)
    || !decision.preSpawnPath.startsWith(GUARD + sep)
    || !decision.preSpawnPath.endsWith(gate === 'P1' ? '/p1-pre-spawn.json' : '/p1b-pre-spawn.json')
    || dirname(dirname(decision.preSpawnPath)) !== GUARD
    || dirname(decision.outputPath) !== GUARD
    || dirname(decision.preSpawnPath) === dirname(decision.outputPath)
    || !safePath(decision.nodePath) || !hex64(decision.nodeSha256)
    || decision.controlMs !== (gate === 'P1' ? 15000 : 5000)
    || decision.cleanupMs !== (gate === 'P1' ? 10000 : 5000)
    || Object.keys(decision.env ?? {}).sort().join(',') !== 'LANG,PATH,TMPDIR'
    || decision.env.PATH !== '/usr/bin:/bin:/usr/sbin:/sbin'
    || decision.env.LANG !== 'C'
    || !safePath(decision.env.TMPDIR)
    || !decision.env.TMPDIR.startsWith(GUARD + sep)
    || !Array.isArray(decision.files) || decision.files.length !== 13) {
    throw new Error('G1_R9_DECISION_SCHEMA_INVALID');
  }
  const required = new Map([
    ['planR4', join(QA, 'SAAS-01-AC10-H5-G1-NETWORK-RECOVERY-PLAN-R4-2026-12-02.md')],
    ['planR5', join(QA, 'SAAS-01-AC10-H5-G1-SOURCE-FREEZE-ADDENDUM-R5-2026-12-02.md')],
    ['qaSourceR4', join(QA, 'SAAS-01-AC10-H5-G1-R4-SOURCE-CANDIDATE-R2-QA-REVIEW-2026-12-02.md')],
    ['qaPlanR5', join(QA, 'SAAS-01-AC10-H5-G1-SOURCE-FREEZE-ADDENDUM-R5-QA-REVIEW-2026-12-02.md')],
    ['qaExecutorSource', null], ['qaSupervisorSource', null],
    ['profile', join(GUARD, 'g1-webkit-5297.sb')],
    ['sandboxExec', '/usr/bin/sandbox-exec'], ['python', '/usr/bin/python3'],
    ['pythonClosure', join(GUARD, 'g1-python-closure-r4.json')],
    ['wrapper', join(GUARD, 'g1-fd-peer-exec-wrapper-r4.py')],
    ['protocol', join(GUARD, 'g1-fd-peer-protocol-r4.mjs')],
    ['lsof', '/usr/sbin/lsof'],
  ]);
  if (decision.files.some(file => !required.has(file.role)
    || (required.get(file.role) !== null && required.get(file.role) !== file.path))
    || new Set(decision.files.map(file => file.role)).size !== required.size) {
    throw new Error('G1_R9_DECISION_FILE_ROLES_INVALID');
  }
  for (const role of ['qaExecutorSource', 'qaSupervisorSource']) {
    const file = decision.files.find(item => item.role === role);
    if (!file || !safePath(file.path) || dirname(file.path) !== QA
      || !/^SAAS-01-AC10-H5-G1-R9-[A-Z0-9-]+QA-REVIEW-2026-12-02\.md$/.test(file.path.slice(QA.length + 1))) {
      throw new Error('G1_R9_QA_ROLE_PATH_INVALID');
    }
  }
  const files = [
    { path: verifierPath, sha256: decision.verifierSha256 },
    { path: executorPath, sha256: decision.executorSha256 },
    { path: supervisorPath, sha256: decision.supervisorSha256 },
    { path: fileURLToPath(import.meta.url), sha256: decision.signedDecisionSourceSha256 },
    { path: resolve(GUARD, 'g1-pre-spawn-link-r9.mjs'), sha256: decision.preSpawnLinkSha256 },
    { path: decision.nodePath, sha256: decision.nodeSha256 },
    ...decision.files,
  ];
  if (new Set(files.map(file => file.path)).size !== files.length) {
    throw new Error('G1_R9_DECISION_DUPLICATE_FILE');
  }
  for (const file of files) await frozenRegular(file.path, file.sha256);
  const closure = decision.files.find(file => file.role === 'pythonClosure');
  const manifest = JSON.parse((await frozenRegular(closure.path, closure.sha256)).toString('utf8'));
  if (manifest.kind !== 'H5_R4_PYTHON_CLOSURE'
    || manifest.modules?.join(',') !== 'hashlib,json,os,socket,stat,struct,sys'
    || !Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new Error('G1_R9_PYTHON_CLOSURE_INVALID');
  }
  for (const file of manifest.files) {
    if (!Number.isSafeInteger(file.size) || file.size < 0) throw new Error('G1_R9_PYTHON_CLOSURE_INVALID');
    const bytes = await frozenRegular(file.path, file.sha256);
    if (bytes.length !== file.size) throw new Error('G1_R9_PYTHON_CLOSURE_CHANGED');
  }
  if (decision.gate === 'P1b') {
    if (!safePath(decision.p1ReceiptPath) || !hex64(decision.p1ReceiptSha256)
      || !safePath(decision.p1QaPath) || !hex64(decision.p1QaSha256)
      || !safePath(decision.p1OutputPath)
      || dirname(decision.p1OutputPath) !== GUARD
      || !/^p1-r9-[a-f0-9]{64}$/.test(decision.p1OutputPath.slice(GUARD.length + 1))
      || !decision.p1ReceiptPath.startsWith(GUARD + sep)
      || !decision.p1QaPath.startsWith(GUARD + sep)
      || dirname(decision.p1ReceiptPath) !== decision.p1OutputPath
      || dirname(decision.p1QaPath) !== decision.p1OutputPath
      || !decision.p1ReceiptPath.endsWith('/p1-receipt.json')
      || !decision.p1QaPath.endsWith('/p1-qa.json')) {
      throw new Error('G1_R9_P1_PROOF_UNFROZEN');
    }
    await frozenRegular(decision.p1ReceiptPath, decision.p1ReceiptSha256);
    await frozenRegular(decision.p1QaPath, decision.p1QaSha256);
  }
  return { decision, sha256: sha256(bytes) };
}
