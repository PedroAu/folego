import { spawn } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { signedDecision } from './g1-signed-decision-r8.mjs';

// This reviewed source must be frozen again with a literal owner key and
// decision. Null pins make direct invocation reject before any child spawn.
const PIN = Object.freeze({ gate: null, decisionPath: null, signaturePath: null,
  decisionSha256: null, signedDecisionSourceSha256: null, publicKeyPem: null });
const SELF = fileURLToPath(import.meta.url);
const GUARD = dirname(SELF);
const EXECUTOR = join(GUARD, 'g1-authority-executor-r8.mjs');
const SUPERVISORS = Object.freeze({
  P1: join(GUARD, 'g1-local-policy-verifier-r8.mjs'),
  P1b: join(GUARD, 'g1-fd-peer-auditor-r8.mjs'),
});
// The verifier does not yet own a durable watchdog for the executor's detached
// supervisor and sandbox descendants. A new reviewed version must replace
// this refusal with whole-tree supervision; changing PIN values is insufficient.
const WHOLE_TREE_WATCHDOG_READY = false;

async function mustBeAbsent(path) {
  try { await lstat(path); throw new Error('G1_R8_OUTPUT_ALREADY_EXISTS'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function run() {
  if (!Object.hasOwn(SUPERVISORS, PIN.gate)) throw new Error('G1_R8_VERIFIER_UNFROZEN');
  const { decision, sha256 } = await signedDecision(PIN, { gate: PIN.gate,
    verifierPath: SELF, executorPath: EXECUTOR, supervisorPath: SUPERVISORS[PIN.gate] });
  if (decision.nodePath !== process.execPath || resolve(process.cwd()) !== GUARD) {
    throw new Error('G1_R8_VERIFIER_CONTEXT_CHANGED');
  }
  await mustBeAbsent(decision.outputPath);
  await mustBeAbsent(dirname(decision.preSpawnPath));
  if (!WHOLE_TREE_WATCHDOG_READY) throw new Error('G1_R8_WHOLE_TREE_WATCHDOG_UNPROVEN');
  const child = spawn(decision.nodePath, [EXECUTOR], {
    cwd: GUARD, shell: false, detached: false, env: decision.env,
    stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
  });
  if (!child.pid || !child.stdio[3]) throw new Error('G1_R8_EXECUTOR_SPAWN_FAILED');
  child.stdio[3].end(JSON.stringify({ kind: 'H5_R8_VERIFIER_TOKEN',
    parentPid: process.pid, gate: PIN.gate, decisionSha256: sha256,
    verifierSha256: decision.verifierSha256 }) + '\n');
  const deadline = decision.controlMs + decision.cleanupMs + 3000;
  const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* fail closed */ } }, deadline);
  const exit = await new Promise(done => {
    child.once('exit', (code, signal) => done({ code, signal }));
    child.once('error', () => done({ code: null, signal: 'SPAWN_ERROR' }));
  });
  clearTimeout(timer);
  if (exit.code !== 0 || exit.signal) throw new Error('G1_R8_EXECUTOR_FAILED');
}

if (process.argv.length === 2 && resolve(process.argv[1] ?? '') === SELF) {
  run().catch(() => { process.stderr.write('G1_R8_VERIFIER_NO_GO\n'); process.exitCode = 1; });
} else if (resolve(process.argv[1] ?? '') === SELF) {
  process.stderr.write('G1_R8_VERIFIER_ARGUMENT_INVALID\n'); process.exitCode = 2;
}
