import { createHash } from 'node:crypto';
import { readSync } from 'node:fs';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { safePath } from './g1-signed-decision-r9.mjs';

const GUARD = dirname(fileURLToPath(import.meta.url));
const hex64 = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const forbiddenComponent = component => /(^|[-_.])(auth|oauth|authorization|identity|secret|secrets|credential|credentials|session|token)(?=[-_.]|$)/i
  .test(component) || /^\.env/i.test(component) || /^\.dev\.vars/i.test(component);
const forbiddenPath = path => path.split(sep).some(forbiddenComponent)
  || /gate[-_ ]?b|saas-01-worker-sink-checkpoint|attempt[-_ ]?5|gc-readiness/i.test(path);

// The caller must pin this module's SHA separately. A receipt is evidence of
// a pre-spawn decision, not a substitute for the external signed verifier.
export async function requirePreSpawnLink({ gate, path, expectedSha256,
  decisionSha256, executorSha256, outputPath, supervisorPath }) {
  const name = gate === 'P1' ? 'p1-pre-spawn.json'
    : gate === 'P1b' ? 'p1b-pre-spawn.json' : null;
  if (!name || (decisionSha256 !== null && !hex64(decisionSha256))
    || !hex64(executorSha256) || !isAbsolute(path ?? '') || path !== resolve(path)
    || basename(path) !== name || !path.startsWith(GUARD + sep)
    || !isAbsolute(outputPath ?? '') || !outputPath.startsWith(GUARD + sep)
    || outputPath !== resolve(outputPath) || !isAbsolute(supervisorPath ?? '')
    || supervisorPath !== resolve(supervisorPath)
    || forbiddenPath(path) || forbiddenPath(outputPath) || forbiddenPath(supervisorPath)) {
    throw new Error('G1_R9_PRE_SPAWN_FREEZE_INCOMPLETE');
  }
  const directory = dirname(path);
  if (directory === dirname(outputPath) || directory === outputPath
    || await realpath(directory) !== directory || await realpath(path) !== path) {
    throw new Error('G1_R9_PRE_SPAWN_PATH_INVALID');
  }
  const parent = await lstat(directory), file = await lstat(path);
  if (!parent.isDirectory() || (parent.mode & 0o777) !== 0o700
    || parent.uid !== process.getuid() || !file.isFile()
    || (file.mode & 0o777) !== 0o600 || file.uid !== process.getuid()
    || file.size < 2 || file.size > 65536) {
    throw new Error('G1_R9_PRE_SPAWN_METADATA_INVALID');
  }
  const bytes = await readFile(path);
  const digest = sha256(bytes);
  // FD5 is a one-line token from the external executor. The receipt digest is
  // dynamic (nonce/PID/time), so it cannot be embedded in this source hash.
  const tokenBytes = [];
  while (tokenBytes.length <= 2048) {
    const byte = Buffer.alloc(1);
    if (readSync(5, byte, 0, 1, null) !== 1) throw new Error('G1_R9_PRE_SPAWN_TOKEN_MISSING');
    if (byte[0] === 10) break;
    tokenBytes.push(byte[0]);
  }
  if (tokenBytes.length > 2048) throw new Error('G1_R9_PRE_SPAWN_TOKEN_LONG');
  const token = JSON.parse(Buffer.from(tokenBytes).toString('utf8'));
  if (token.kind !== 'H5_R9_EXECUTOR_TOKEN' || token.gate !== gate
    || token.parentPid !== process.ppid || !hex64(token.decisionSha256)
    || (decisionSha256 !== null && token.decisionSha256 !== decisionSha256)
    || token.executorSha256 !== executorSha256 || token.preSpawnSha256 !== digest) {
    throw new Error('G1_R9_PRE_SPAWN_TOKEN_INVALID');
  }
  if (expectedSha256 !== null && expectedSha256 !== digest) {
    throw new Error('G1_R9_PRE_SPAWN_CHANGED');
  }
  const receipt = JSON.parse(bytes.toString('utf8'));
  if (receipt.kind !== 'H5_R9_PRE_SPAWN' || receipt.gate !== gate
    || receipt.state !== 'VERIFIED_BEFORE_SPAWN'
    || receipt.spawnStarted !== false || receipt.executorPid !== process.ppid
    || receipt.outputPath !== outputPath || receipt.supervisorPath !== supervisorPath
    || receipt.decisionSha256 !== token.decisionSha256
    || receipt.executorSha256 !== executorSha256
    || receipt.nonce !== token.nonce || !hex64(receipt.nonce) || receipt.retries !== 0) {
    throw new Error('G1_R9_PRE_SPAWN_LINK_INVALID');
  }
  const proof = receipt.p1Proof;
  if (gate === 'P1b') {
    if (!proof || !safePath(proof.outputPath) || !safePath(proof.receiptPath)
      || !safePath(proof.qaPath) || !hex64(proof.receiptSha256)
      || !hex64(proof.qaSha256) || dirname(proof.outputPath) !== GUARD
      || !/^p1-r9-[a-f0-9]{64}$/.test(basename(proof.outputPath))
      || proof.receiptPath !== `${proof.outputPath}/p1-receipt.json`
      || proof.qaPath !== `${proof.outputPath}/p1-qa.json`) {
      throw new Error('G1_R9_SIGNED_P1_PROOF_INVALID');
    }
  } else if (proof !== null) throw new Error('G1_R9_SIGNED_P1_PROOF_INVALID');
  return { path, sha256: digest, executorPid: receipt.executorPid,
    decisionSha256: token.decisionSha256, nonce: receipt.nonce, gate,
    p1Proof: proof };
}

export async function preSpawnLinkUnchanged(link) {
  if (!link || !hex64(link.sha256) || await realpath(link.path) !== link.path) return false;
  const info = await lstat(link.path);
  return info.isFile() && info.uid === process.getuid()
    && (info.mode & 0o777) === 0o600 && sha256(await readFile(link.path)) === link.sha256;
}
