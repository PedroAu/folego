import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const GUARD = dirname(SELF);
const WATCHDOG = join(GUARD, 'g1-independent-watchdog-r11.py');
const VERIFIER = join(GUARD, 'g1-external-verifier-r11.mjs');
const EXECUTOR = join(GUARD, 'g1-authority-executor-r11.mjs');
const HEX64 = /^[0-9a-f]{64}$/;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// No owner key or executable chain is frozen. This source only validates a
// prospective signed envelope. It cannot launch watchdog, executor or G1.
const OPERATIONAL_PIN = Object.freeze({
  gate: null, decisionPath: null, signaturePath: null,
  publicKeyPem: null, verifierSha256: null, executorSha256: null,
  watchdogSha256: null, sourceQaSha256: null,
});

const exactKeys = (value, expected) => value && typeof value === 'object'
  && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === [...expected].sort().join(',');

function privateReceiptPath(value, gate, id) {
  return typeof value === 'string' && value === resolve(value)
    && value === join(GUARD, `${gate.toLowerCase()}-r11-${id}-watchdog`)
    && value.startsWith(GUARD + sep);
}

export async function verifyR11TopologyEnvelope({ decisionBytes, signature,
  publicKeyPem, expectedWatchdogSha256 }) {
  if (!Buffer.isBuffer(decisionBytes) || decisionBytes.length < 2
    || decisionBytes.length > 65536 || !Buffer.isBuffer(signature)
    || signature.length !== 64 || typeof publicKeyPem !== 'string'
    || !HEX64.test(expectedWatchdogSha256 ?? '')) {
    throw new Error('G1_R11_AUTHORITY_INPUT_INVALID');
  }
  const key = createPublicKey(publicKeyPem);
  if (key.asymmetricKeyType !== 'ed25519'
    || !verify(null, decisionBytes, key, signature)) {
    throw new Error('G1_R11_AUTHORITY_SIGNATURE_INVALID');
  }
  const decision = JSON.parse(decisionBytes.toString('utf8'));
  const fields = ['kind', 'gate', 'decisionId', 'singleInvocation', 'zeroRetry',
    'watchdogPath', 'watchdogSha256', 'verifierPath', 'verifierSha256',
    'executorPath', 'executorSha256', 'watchdogReceiptDir', 'controlMs',
    'cleanupMs', 'wallMs', 'topology'];
  if (!exactKeys(decision, fields) || decision.kind !== 'H5_R11_WATCHDOG_TOPOLOGY_DECISION'
    || !['P1', 'P1b'].includes(decision.gate) || !HEX64.test(decision.decisionId ?? '')
    || decision.singleInvocation !== true || decision.zeroRetry !== true
    || decision.watchdogPath !== WATCHDOG
    || decision.watchdogSha256 !== expectedWatchdogSha256
    || decision.verifierPath !== VERIFIER || !HEX64.test(decision.verifierSha256 ?? '')
    || decision.executorPath !== EXECUTOR || !HEX64.test(decision.executorSha256 ?? '')
    || !privateReceiptPath(decision.watchdogReceiptDir, decision.gate,
      decision.decisionId) || decision.controlMs !== (decision.gate === 'P1' ? 15000 : 5000)
    || decision.cleanupMs !== (decision.gate === 'P1' ? 10000 : 5000)
    || decision.wallMs !== decision.controlMs + decision.cleanupMs) {
    throw new Error('G1_R11_AUTHORITY_SCHEMA_INVALID');
  }
  const topology = decision.topology;
  if (!exactKeys(topology, ['watchdog', 'executor', 'supervisor', 'sandboxDescendants'])
    || !exactKeys(topology.watchdog, ['independent', 'spawnsExecutor', 'detachedFromVerifier'])
    || !exactKeys(topology.executor, ['newSession', 'processGroupLeader', 'spawnedByWatchdog'])
    || !exactKeys(topology.supervisor, ['detached', 'spawnedByExecutor', 'inheritsExecutorGroup'])
    || !exactKeys(topology.sandboxDescendants, ['inheritSupervisorGroup', 'escapeIsNoGo'])
    || topology.watchdog.independent !== true
    || topology.watchdog.spawnsExecutor !== true
    || topology.watchdog.detachedFromVerifier !== true
    || topology.executor.newSession !== true
    || topology.executor.processGroupLeader !== true
    || topology.executor.spawnedByWatchdog !== true
    || topology.supervisor.detached !== false
    || topology.supervisor.spawnedByExecutor !== true
    || topology.supervisor.inheritsExecutorGroup !== true
    || topology.sandboxDescendants.inheritSupervisorGroup !== true
    || topology.sandboxDescendants.escapeIsNoGo !== true) {
    throw new Error('G1_R11_AUTHORITY_TOPOLOGY_INVALID');
  }
  if (await realpath(WATCHDOG) !== WATCHDOG
    || sha256(await readFile(WATCHDOG)) !== expectedWatchdogSha256) {
    throw new Error('G1_R11_WATCHDOG_SOURCE_CHANGED');
  }
  return { decision, decisionSha256: sha256(decisionBytes) };
}

export function operationallyFrozen() {
  // A signed topology envelope is insufficient: the R11 verifier/executor
  // files and owner/host/QA freeze do not exist. This stays a hard refusal.
  if (Object.values(OPERATIONAL_PIN).some(value => value === null)) {
    throw new Error('G1_R11_OPERATIONAL_AUTHORITY_UNFROZEN');
  }
  throw new Error('G1_R11_OPERATIONAL_DISPATCH_NOT_IMPLEMENTED');
}

if (resolve(process.argv[1] ?? '') === SELF) {
  try { operationallyFrozen(); }
  catch { process.stderr.write('G1_R11_NO_GO\n'); process.exitCode = 1; }
}
