import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import {
  chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync,
  renameSync, rmSync, statSync, writeFileSync, writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ATTEMPT_ID = 'attempt-3';
const CHECKPOINT = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(CHECKPOINT, '../..');
const ATTEMPT = join(CHECKPOINT, ATTEMPT_ID);
const LOCK = join(CHECKPOINT, `.${ATTEMPT_ID}.lock`);
const PREFLIGHT_DEADLINE_MS = 20_000;
const WORKLOAD_DEADLINE_MS = 90_000;
const CLEANUP_RESERVE_MS = 15_000;
const RESULT_WRITE_RESERVE_MS = 5_000;
const CHILD_CUTOFF_MS = 110_000;
const EXTERNAL_FINALIZATION_MS = 20_000;
const CANDIDATE_FINALIZER_MS = 12_000;
const COMMIT_PHASE_MS = 5_000;
const RED_TERMINAL_RESERVE_MS = 3_000;
const RUNNER_MAXIMUM_MS = 150_000;
const TERMINATION_GRACE_MS = 2_000;
const IPC_MAX_EVENTS = 64;
const IPC_MAX_MESSAGE_BYTES = 512;
const IPC_MAX_TOTAL_BYTES = 32 * 1024;
const IPC_PASS_EVENTS = 38;
const OUTPUT_MAX_BYTES = 1024;
const OUTPUT_MAX_CHUNKS = 8;
const STAGES = [
  'PREFLIGHT_HASH', 'BOOT_COPY', 'BOOT_CONFIG', 'BOOT_MINIFLARE', 'BOOT_DB', 'BOOT_MIGRATE',
  'SINK_01_CANARY', 'EGRESS_CANARY', 'SINK_02', 'SINK_03', 'SINK_04', 'SINK_05', 'SINK_06',
  'SINK_07', 'SINK_08', 'SINK_09', 'FINAL_VALIDATE', 'CLEANUP', 'RESULT_WRITE',
];
const STAGE_SET = new Set(STAGES);
const TRANSITIONS = new Set(['ENTER', 'COMPLETE', 'WATCHDOG']);
const PRIMARY_CODES = new Set([
  'PREFLIGHT_HASH_DRIFT', 'PREFLIGHT_TIMEOUT', 'PREFLIGHT_FAILED', 'IPC_SCHEMA_INVALID',
  'IPC_ORDER_INVALID', 'IPC_BUDGET_EXCEEDED', 'IPC_ACK_FAILED', 'CHILD_TIMEOUT',
  'WORKLOAD_TIMEOUT', 'CLEANUP_TIMEOUT', 'RESULT_WRITE_TIMEOUT', 'RUNTIME_FAILED',
  'RUNTIME_OUTPUT_INVALID', 'RESULT_INVALID', 'ARTIFACT_DRIFT', 'RUNNER_TIMEOUT',
  'INTERRUPTED', 'COMMIT_FAILED', 'CHECKPOINT_FAILED',
]);
const CLEANUP_CODES = new Set([
  'PROCESS_GROUP_STILL_RUNNING', 'TEMP_REMOVE_UNCONFIRMED', 'FINALIZATION_TIMEOUT',
  'FINALIZER_FAILED', 'TERMINAL_WRITE_FAILED', 'CHECKPOINT_CLEANUP_FAILED',
]);
const PRESERVED_BASELINE = Object.freeze({
  'tests/helpers/saas-worker-sink-fixture.mjs': '5ee2a039dcce9bc5e0abea0285dbedfff960f33ba64847e554a39fbddfcd3509',
  'tests/saas-worker-sink.runtime.ts': 'f13b551365a265f11697ca10cdd41c6caf448ae57bd5327df31ebb7ff6e06028',
  'qa/saas-01-worker-sink-checkpoint/run.mjs': 'd50c76c51823d3976a1b7d15ea12baf7d13f81e0d758c2b31dc17700f53cbf7a',
  'qa/saas-01-worker-sink-checkpoint/.attempt-2.lock': '6c32476006b82d4978b48bd4b5c9ef594682c9c3817fb6fc975c752eee936878',
  'qa/saas-01-worker-sink-checkpoint/ATTEMPT-2-PREFLIGHT.md': 'adc5c75e3e46f82b1cce35d6e3475cde81b25033ecb28dc190d44864bff0266a',
  'qa/saas-01-worker-sink-checkpoint/attempt-2-preflight.json': 'b7196a636fe0d6c42caeb9d9d0c7e9c0e31a4a8d8808c7fe9fe25491cb2badd4',
  'qa/saas-01-worker-sink-checkpoint/attempt-2/failure.json': 'b7bc63b4b889722541faeecd317da84746457dfac7238569404d857134a546fc',
  'qa/saas-01-worker-sink-checkpoint/attempt-2/run.stdout': 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  'qa/saas-01-worker-sink-checkpoint/attempt-2/run.stderr': '56347f363a0abc13b63d76f646d7fefb435c43c6b5964f129e6d9fcdeaf4d21b',
  'qa/saas-01-worker-sink-checkpoint/attempt-1-review.json': 'ea68c6f3cb281d0ddbaefbb8e186a48b8f412b11df384befccd4e506405e3fae',
  'qa/saas-01-worker-sink-checkpoint/failure.json': 'a768c2d10a205aeefb6d371abeba819082d341d785f8423e576c46a4506a179c',
  'qa/saas-01-worker-sink-checkpoint/run.stdout': 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  'qa/saas-01-worker-sink-checkpoint/run.stderr': '56347f363a0abc13b63d76f646d7fefb435c43c6b5964f129e6d9fcdeaf4d21b',
  'qa/saas-01-worker-sink-checkpoint/POST-RUN-ATTEMPT-2.md': '1978b014ee4303fc8a6ab02221b5d4d5d8734f6710cde276a4d821b851c3d01c',
  'qa/saas-01-worker-sink-checkpoint/post-run-attempt-2.json': '7c29d2a60eebe655d53d200a4b1a5442be78abed1e613934dbb4fad581340597',
});
const EXPECTED_ATTEMPT2_FILES = ['failure.json', 'run.stderr', 'run.stdout'];
const STATIC_FILES = [
  'package.json', 'package-lock.json',
  'tests/helpers/saas-worker-sink-attempt3-fixture.mjs', 'tests/saas-worker-sink-attempt3.runtime.ts',
  'qa/saas-01-worker-sink-checkpoint/run-attempt-3.mjs',
  'qa/saas-01-worker-sink-checkpoint/ATTEMPT-3-PREFLIGHT.md',
  'qa/saas-01-worker-sink-checkpoint/attempt-3-preflight.json',
];
const LOADED_TREES = ['dist/server', 'dist/client', 'drizzle'];
const sha256 = value => createHash('sha256').update(value).digest('hex');
const delay = milliseconds => new Promise(resolveDelay => setTimeout(resolveDelay, milliseconds));

function fsyncDirectory(path) {
  const descriptor = openSync(path, 'r');
  try { fsyncSync(descriptor); } finally { closeSync(descriptor); }
}

function exclusiveWriteSync(path, value) {
  const descriptor = openSync(path, 'wx', 0o600);
  try {
    writeFileSync(descriptor, typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`);
    fsyncSync(descriptor);
  } finally { closeSync(descriptor); }
  fsyncDirectory(dirname(path));
}

function atomicJsonSync(path, value) {
  if (existsSync(path)) throw new Error('TERMINAL_WRITE_FAILED');
  const encoded = `${JSON.stringify(value, null, 2)}\n`;
  const temporary = join(dirname(path), `.${Date.now()}-${process.pid}-${randomUUID()}.tmp`);
  let renamed = false;
  try {
    const descriptor = openSync(temporary, 'wx', 0o600);
    try { writeFileSync(descriptor, encoded); fsyncSync(descriptor); } finally { closeSync(descriptor); }
    renameSync(temporary, path);
    renamed = true;
    fsyncDirectory(dirname(path));
    const retained = readFileSync(path, 'utf8');
    if (retained !== encoded || JSON.stringify(JSON.parse(retained)) !== JSON.stringify(value)) {
      throw new Error('TERMINAL_WRITE_FAILED');
    }
  } finally {
    if (!renamed && existsSync(temporary)) rmSync(temporary, { force: true });
  }
}

function atomicBytesSync(path, value) {
  if (existsSync(path)) throw new Error('TERMINAL_WRITE_FAILED');
  const encoded = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
  const temporary = join(dirname(path), `.${Date.now()}-${process.pid}-${randomUUID()}.tmp`);
  let renamed = false;
  try {
    const descriptor = openSync(temporary, 'wx', 0o600);
    try { writeFileSync(descriptor, encoded); fsyncSync(descriptor); } finally { closeSync(descriptor); }
    renameSync(temporary, path);
    renamed = true;
    fsyncDirectory(dirname(path));
    if (!readFileSync(path).equals(encoded)) throw new Error('TERMINAL_WRITE_FAILED');
  } finally {
    if (!renamed && existsSync(temporary)) rmSync(temporary, { force: true });
  }
}

function quarantinePassArtifacts() {
  const names = ['evidence-manifest.json', 'results.json', 'run.stdout', 'run.stderr', 'terminal.json', 'pass-receipt.json'];
  for (const name of names) {
    const source = join(ATTEMPT, name);
    if (!existsSync(source)) continue;
    const quarantine = join(ATTEMPT, `${name}.uncommitted`);
    if (existsSync(quarantine)) throw new Error('TERMINAL_WRITE_FAILED');
    renameSync(source, quarantine);
  }
  fsyncDirectory(ATTEMPT);
}

function addFile(manifest, name) {
  const path = join(PACKAGE, name);
  const info = statSync(path);
  if (!info.isFile() || info.size < 1) throw new Error('CHECKPOINT_FAILED');
  manifest[name] = { sha256: sha256(readFileSync(path)), bytes: info.size };
}

function addTree(manifest, rootName, directory = join(PACKAGE, rootName)) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error('CHECKPOINT_FAILED');
    if (entry.isDirectory()) addTree(manifest, rootName, path);
    else if (entry.isFile()) addFile(manifest, relative(PACKAGE, path));
    else throw new Error('CHECKPOINT_FAILED');
  }
}

function artifactManifest() {
  const files = {};
  for (const name of STATIC_FILES) addFile(files, name);
  for (const name of LOADED_TREES) addTree(files, name);
  return Object.fromEntries(Object.entries(files).sort(([left], [right]) => left.localeCompare(right)));
}

function packageVersion(name) {
  const path = join(PACKAGE, 'node_modules', name, 'package.json');
  const bytes = readFileSync(path);
  const value = JSON.parse(bytes.toString('utf8'));
  if (typeof value.version !== 'string' || !value.version) throw new Error('CHECKPOINT_FAILED');
  return { version: value.version, packageJsonSha256: sha256(bytes) };
}

function preservedBaseline() {
  const actual = {};
  for (const [name, expected] of Object.entries(PRESERVED_BASELINE)) {
    const path = join(PACKAGE, name);
    const info = statSync(path);
    const hash = info.isFile() ? sha256(readFileSync(path)) : '';
    actual[name] = hash;
    if (hash !== expected) throw new Error('PREFLIGHT_HASH_DRIFT');
  }
  const entries = readdirSync(join(CHECKPOINT, 'attempt-2')).sort();
  if (JSON.stringify(entries) !== JSON.stringify(EXPECTED_ATTEMPT2_FILES)) throw new Error('PREFLIGHT_HASH_DRIFT');
  return actual;
}

function manifestDigest(manifest) { return sha256(JSON.stringify(manifest)); }
function sameManifest(left, right) { return JSON.stringify(left) === JSON.stringify(right); }
function primaryCode(error) {
  const value = error instanceof Error ? error.message : '';
  return PRIMARY_CODES.has(value) ? value : 'CHECKPOINT_FAILED';
}
function cleanupCode(error) {
  const value = error instanceof Error ? error.message : '';
  return CLEANUP_CODES.has(value) ? value : 'CHECKPOINT_CLEANUP_FAILED';
}

function validateRuntime(value) {
  const time = value.budgets?.time;
  if (value.status !== 'CANDIDATE_READY' || value.attemptId !== ATTEMPT_ID
    || value.oracles?.filter(item => /^SINK-0[1-9]$/.test(item.id)).length !== 9
    || value.oracles?.some(item => item.status !== 'READY')
    || value.cleanup?.closed !== true || value.cleanup?.disposed !== true || value.cleanup?.removed !== true
    || value.controls?.egress?.attempts !== 1 || value.controls?.egress?.denied !== 1 || value.controls?.egress?.canary !== 1
    || time?.preflightMaximumMs !== PREFLIGHT_DEADLINE_MS || time?.workloadMaximumMs !== WORKLOAD_DEADLINE_MS
    || time?.cleanupReserveMs !== CLEANUP_RESERVE_MS || time?.resultWriteReserveMs !== RESULT_WRITE_RESERVE_MS
    || time?.childCutoffMs !== CHILD_CUTOFF_MS || time?.externalFinalizationMs !== EXTERNAL_FINALIZATION_MS
    || time?.runnerMaximumMs !== RUNNER_MAXIMUM_MS) throw new Error('RESULT_INVALID');
}

function validateJournal(path) {
  const bytes = readFileSync(path);
  if (bytes.byteLength > IPC_MAX_TOTAL_BYTES) throw new Error('IPC_BUDGET_EXCEEDED');
  const lines = bytes.toString('utf8').split('\n').filter(Boolean);
  if (lines.length !== IPC_PASS_EVENTS) throw new Error('IPC_ORDER_INVALID');
  let sequence = 0;
  let priorIndex = 0;
  let priorTransition;
  for (const line of lines) {
    if (Buffer.byteLength(line, 'utf8') > IPC_MAX_MESSAGE_BYTES) throw new Error('IPC_BUDGET_EXCEEDED');
    const value = JSON.parse(line);
    if (JSON.stringify(Object.keys(value).sort()) !== JSON.stringify(['elapsedMs', 'seq', 'stage', 'transition', 'v'])
      || value.v !== 1 || value.seq !== ++sequence || !STAGE_SET.has(value.stage)
      || !TRANSITIONS.has(value.transition) || value.transition === 'WATCHDOG'
      || !Number.isSafeInteger(value.elapsedMs) || value.elapsedMs < 0) throw new Error('IPC_SCHEMA_INVALID');
    const index = STAGES.indexOf(value.stage);
    if (index < priorIndex || index > priorIndex + 1
      || (index > priorIndex && (value.transition !== 'ENTER' || priorTransition !== 'COMPLETE'))
      || (index === priorIndex && priorTransition === undefined && value.transition !== 'ENTER')
      || (index === priorIndex && priorTransition === 'ENTER' && value.transition !== 'COMPLETE')) {
      throw new Error('IPC_ORDER_INVALID');
    }
    priorIndex = index;
    priorTransition = value.transition;
  }
  if (sequence !== IPC_PASS_EVENTS || STAGES[priorIndex] !== 'RESULT_WRITE' || priorTransition !== 'COMPLETE') {
    throw new Error('IPC_ORDER_INVALID');
  }
  return { events: sequence, bytes: bytes.byteLength, lastStage: STAGES[priorIndex], lastTransition: priorTransition };
}

function preflightChild() {
  const tempRoot = process.env.SINK_ATTEMPT3_TEMP_ROOT;
  if (!tempRoot || resolve(tempRoot) !== tempRoot) throw new Error('PREFLIGHT_FAILED');
  mkdirSync(tempRoot, { recursive: false, mode: 0o700 });
  chmodSync(tempRoot, 0o700);
  const baselineBefore = preservedBaseline();
  const beforeManifest = artifactManifest();
  atomicJsonSync(join(tempRoot, 'preflight-candidate.json'), {
    status: 'CANDIDATE_READY', attemptId: ATTEMPT_ID, baselineBefore,
    beforeManifest, beforeManifestSha256: manifestDigest(beforeManifest),
    versions: { node: process.version, miniflare: packageVersion('miniflare'), workerd: packageVersion('workerd') },
  });
  process.stdout.write('SINK_ATTEMPT3_PREFLIGHT_READY\n');
}

function finalizerChild() {
  const preflight = JSON.parse(readFileSync(join(ATTEMPT, 'candidate-preflight.json'), 'utf8'));
  const supervisor = JSON.parse(readFileSync(join(ATTEMPT, 'candidate-supervisor.json'), 'utf8'));
  const runtimeBytes = readFileSync(join(ATTEMPT, 'candidate-runtime.json'));
  const runtime = JSON.parse(runtimeBytes.toString('utf8'));
  validateRuntime(runtime);
  const journal = validateJournal(join(ATTEMPT, 'progress.jsonl'));
  const baselineAfter = preservedBaseline();
  if (JSON.stringify(preflight.baselineBefore) !== JSON.stringify(baselineAfter)) throw new Error('PREFLIGHT_HASH_DRIFT');
  const afterManifest = artifactManifest();
  if (!sameManifest(preflight.beforeManifest, afterManifest)) throw new Error('ARTIFACT_DRIFT');
  if (supervisor.exit !== 0 || supervisor.signal !== null || supervisor.timedOut !== false
    || supervisor.cleanup?.processGroupStopped !== true || supervisor.cleanup?.runnerTempRootRemoved !== true
    || supervisor.lastStage !== 'RESULT_WRITE' || supervisor.seq !== IPC_PASS_EVENTS
    || supervisor.ipcEvents !== IPC_PASS_EVENTS
    || supervisor.output?.stdoutBytes !== Buffer.byteLength(`${JSON.stringify({ status: 'CANDIDATE_READY', oracles: 9, localSyntheticOnly: true })}\n`)
    || supervisor.output?.stderrBytes !== 0) {
    throw new Error('RESULT_INVALID');
  }
  atomicJsonSync(join(ATTEMPT, 'candidate-evidence.json'), {
    status: 'CANDIDATE_READY', attemptId: ATTEMPT_ID, versions: preflight.versions,
    preservedAttempt2: { before: preflight.baselineBefore, after: baselineAfter },
    before: { digest: preflight.beforeManifestSha256, files: preflight.beforeManifest },
    after: { digest: manifestDigest(afterManifest), files: afterManifest },
    journal, drift: false, cleanup: { internal: runtime.cleanup, external: supervisor.cleanup },
  });
  atomicJsonSync(join(ATTEMPT, 'candidate-results.json'), {
    status: 'CANDIDATE_READY', attemptId: ATTEMPT_ID, oracles: 9,
    runtimeResultSha256: sha256(runtimeBytes), sourceManifestSha256: preflight.beforeManifestSha256,
    artifactDrift: false, automaticRerunAllowed: false,
  });
  process.stdout.write('SINK_ATTEMPT3_FINALIZER_READY\n');
}

function commitChild() {
  const preflight = JSON.parse(readFileSync(join(ATTEMPT, 'candidate-preflight.json'), 'utf8'));
  const supervisor = JSON.parse(readFileSync(join(ATTEMPT, 'candidate-supervisor.json'), 'utf8'));
  const freeze = JSON.parse(readFileSync(join(ATTEMPT, 'candidate-freeze-authority.json'), 'utf8'));
  const runtime = JSON.parse(readFileSync(join(ATTEMPT, 'candidate-runtime.json'), 'utf8'));
  const evidence = JSON.parse(readFileSync(join(ATTEMPT, 'candidate-evidence.json'), 'utf8'));
  const results = JSON.parse(readFileSync(join(ATTEMPT, 'candidate-results.json'), 'utf8'));
  if (freeze.status !== 'CANDIDATE_FROZEN' || freeze.attemptId !== ATTEMPT_ID
    || freeze.lastStage !== 'RESULT_WRITE' || freeze.seq !== IPC_PASS_EVENTS
    || evidence.status !== 'CANDIDATE_READY' || results.status !== 'CANDIDATE_READY') {
    throw new Error('COMMIT_FAILED');
  }
  const baselineCommit = preservedBaseline();
  const manifestCommit = artifactManifest();
  if (JSON.stringify(evidence.preservedAttempt2?.after) !== JSON.stringify(baselineCommit)
    || !sameManifest(evidence.after?.files, manifestCommit)
    || !sameManifest(preflight.beforeManifest, manifestCommit)) throw new Error('ARTIFACT_DRIFT');
  const terminal = {
    status: 'PASS', attemptId: ATTEMPT_ID, lastStage: supervisor.lastStage, seq: supervisor.seq,
    exit: supervisor.exit, signal: supervisor.signal, timedOut: false,
    cleanup: { internal: runtime.cleanup, external: supervisor.cleanup },
    codes: { primaryFailure: null, cleanupFailure: null }, automaticRerunAllowed: false,
  };
  const stdout = `${JSON.stringify({ status: 'PASS', oracles: 9, localSyntheticOnly: true })}\n`;
  atomicJsonSync(join(ATTEMPT, 'evidence-manifest.json'), { ...evidence, status: 'PASS' });
  atomicJsonSync(join(ATTEMPT, 'results.json'), { ...results, status: 'PASS' });
  atomicBytesSync(join(ATTEMPT, 'run.stdout'), stdout);
  atomicBytesSync(join(ATTEMPT, 'run.stderr'), '');
  atomicJsonSync(join(ATTEMPT, 'terminal.json'), terminal);
  const committed = ['evidence-manifest.json', 'results.json', 'run.stdout', 'run.stderr', 'terminal.json'];
  atomicJsonSync(join(ATTEMPT, 'pass-receipt.json'), {
    status: 'PASS_COMMITTED', attemptId: ATTEMPT_ID,
    files: Object.fromEntries(committed.map(name => [name, sha256(readFileSync(join(ATTEMPT, name)))])),
  });
  process.stdout.write('SINK_ATTEMPT3_COMMIT_READY\n');
}

function cleanupChild() {
  const tempRoot = process.env.SINK_ATTEMPT3_TEMP_ROOT;
  if (!tempRoot || resolve(tempRoot) !== tempRoot || !tempRoot.startsWith(`${tmpdir()}/folego-worker-sink-attempt3-`)) {
    throw new Error('CHECKPOINT_CLEANUP_FAILED');
  }
  if (existsSync(tempRoot)) rmSync(tempRoot, { recursive: true, force: true });
  if (existsSync(tempRoot)) throw new Error('TEMP_REMOVE_UNCONFIRMED');
  process.stdout.write('SINK_ATTEMPT3_CLEANUP_READY\n');
}

function terminalChild() {
  const candidatePath = join(ATTEMPT, 'candidate-terminal-red.json');
  const terminal = JSON.parse(readFileSync(candidatePath, 'utf8'));
  if (terminal.status !== 'RED' || terminal.attemptId !== ATTEMPT_ID
    || terminal.automaticRerunAllowed !== false || !PRIMARY_CODES.has(terminal.codes?.primaryFailure)
    || (terminal.codes.cleanupFailure !== null && !CLEANUP_CODES.has(terminal.codes.cleanupFailure))) {
    throw new Error('TERMINAL_WRITE_FAILED');
  }
  quarantinePassArtifacts();
  atomicBytesSync(join(ATTEMPT, 'run.stdout'), '');
  atomicBytesSync(join(ATTEMPT, 'run.stderr'), 'SINK_ATTEMPT3_RED\n');
  atomicJsonSync(join(ATTEMPT, 'terminal.json'), terminal);
  const terminalBytes = readFileSync(join(ATTEMPT, 'terminal.json'));
  atomicJsonSync(join(ATTEMPT, 'red-receipt.json'), {
    status: 'RED_COMMITTED', attemptId: ATTEMPT_ID, terminalSha256: sha256(terminalBytes),
  });
  process.stdout.write('SINK_ATTEMPT3_TERMINAL_RED_READY\n');
}

const mode = process.argv[2];
if (mode === '--preflight-child') {
  try { preflightChild(); } catch { process.stderr.write('SINK_ATTEMPT3_PREFLIGHT_RED\n'); process.exitCode = 1; }
} else if (mode === '--finalize-child') {
  try { finalizerChild(); } catch { process.stderr.write('SINK_ATTEMPT3_FINALIZER_RED\n'); process.exitCode = 1; }
} else if (mode === '--commit-child') {
  try { commitChild(); } catch { process.stderr.write('SINK_ATTEMPT3_COMMIT_RED\n'); process.exitCode = 1; }
} else if (mode === '--cleanup-child') {
  try { cleanupChild(); } catch { process.stderr.write('SINK_ATTEMPT3_CLEANUP_RED\n'); process.exitCode = 1; }
} else if (mode === '--terminal-child') {
  try { terminalChild(); } catch { process.stderr.write('SINK_ATTEMPT3_TERMINAL_WRITE_RED\n'); process.exitCode = 1; }
} else {
  await supervisor();
}

async function supervisor() {
  const runnerStartedAt = Date.now();
  const globalDeadline = runnerStartedAt + RUNNER_MAXIMUM_MS;
  let attemptCreated = false;
  let journalDescriptor;
  let tempRoot = join(tmpdir(), `folego-worker-sink-attempt3-${process.pid}-${randomUUID()}`);
  let currentChild;
  let currentStop;
  let childSerial = 0;
  let activeChildToken = 0;
  let ipcFailure;
  let lastStage = 'PREFLIGHT_HASH';
  let lastStageIndex = 0;
  let lastTransition;
  let lastSequence = 0;
  let lastElapsedMs = 0;
  let ipcEvents = 0;
  let ipcBytes = 0;
  let watchdogSeen = false;
  let childExit = null;
  let childSignal = null;
  let childTimedOut = false;
  let runnerTimedOut = false;
  let interrupted = false;
  let primaryFailure = null;
  let cleanupFailure = null;
  let internalCleanup = 'UNKNOWN';
  let externalCleanupState = { processGroupStopped: false, runnerTempRootRemoved: false };
  let candidatePass = false;
  let runtimeOutput = '';
  let phaseTimer;
  let finalizationStartedAt;
  let decisionFrozen = false;
  let transportBlocked = false;

  const clearPhaseTimer = () => { if (phaseTimer) clearTimeout(phaseTimer); phaseTimer = undefined; };
  const isActiveChild = (target, token) => currentChild === target && activeChildToken === token;
  const killGroup = (target, signal) => {
    if (!target?.pid) return;
    try {
      if (process.platform === 'win32') target.kill(signal);
      else process.kill(-target.pid, signal);
    } catch (error) { if (error?.code !== 'ESRCH') throw error; }
  };
  const groupRunning = (target = currentChild) => {
    if (!target?.pid) return false;
    if (process.platform === 'win32') return target.exitCode === null && target.signalCode === null;
    try { process.kill(-target.pid, 0); return true; }
    catch (error) { if (error?.code === 'ESRCH') return false; throw error; }
  };
  const stopGroup = async (target = currentChild, token = activeChildToken) => {
    if (!target) return;
    if (currentStop) return currentStop;
    const stopping = (async () => {
      if (!groupRunning(target)) return;
      killGroup(target, 'SIGTERM');
      let deadline = Math.min(Date.now() + TERMINATION_GRACE_MS, globalDeadline);
      while (groupRunning(target) && Date.now() < deadline) await delay(10);
      if (groupRunning(target)) killGroup(target, 'SIGKILL');
      deadline = Math.min(Date.now() + TERMINATION_GRACE_MS, globalDeadline);
      while (groupRunning(target) && Date.now() < deadline) await delay(10);
      if (groupRunning(target)) throw new Error('PROCESS_GROUP_STILL_RUNNING');
    })();
    currentStop = stopping;
    try { await stopping; } finally {
      if (currentStop === stopping && isActiveChild(target, token)) currentStop = undefined;
    }
  };
  const failAndStop = (code, cleanup = false, target = currentChild, token = activeChildToken) => {
    if (!target || !isActiveChild(target, token)) return;
    if (!decisionFrozen) {
      if (cleanup) cleanupFailure ??= code;
      else primaryFailure ??= code;
    }
    void stopGroup(target, token).catch(error => { if (isActiveChild(target, token)) cleanupFailure ??= cleanupCode(error); });
  };
  const startPhaseTimer = (milliseconds, code, target, token) => {
    clearPhaseTimer();
    phaseTimer = setTimeout(() => failAndStop(code, false, target, token), milliseconds);
  };
  const recordTransition = (value, target = currentChild, token = activeChildToken) => {
    if (watchdogSeen) throw new Error('IPC_ORDER_INVALID');
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || JSON.stringify(Object.keys(value).sort()) !== JSON.stringify(['elapsedMs', 'seq', 'stage', 'transition', 'v'])) {
      throw new Error('IPC_SCHEMA_INVALID');
    }
    if (value.v !== 1 || !Number.isSafeInteger(value.seq) || value.seq !== lastSequence + 1
      || !STAGE_SET.has(value.stage) || !TRANSITIONS.has(value.transition)
      || !Number.isSafeInteger(value.elapsedMs) || value.elapsedMs < lastElapsedMs) throw new Error('IPC_SCHEMA_INVALID');
    const encoded = JSON.stringify(value);
    const bytes = Buffer.byteLength(encoded, 'utf8');
    if (bytes > IPC_MAX_MESSAGE_BYTES || ipcEvents + 1 > IPC_MAX_EVENTS || ipcBytes + bytes + 1 > IPC_MAX_TOTAL_BYTES) {
      throw new Error('IPC_BUDGET_EXCEEDED');
    }
    const stageIndex = STAGES.indexOf(value.stage);
    const cleanupSkip = value.stage === 'CLEANUP' && stageIndex > lastStageIndex;
    if (stageIndex < lastStageIndex || (stageIndex > lastStageIndex + 1 && !cleanupSkip)
      || (stageIndex > lastStageIndex && value.transition !== 'ENTER')
      || (stageIndex === lastStageIndex && value.transition === 'ENTER' && lastTransition !== undefined)
      || (stageIndex > lastStageIndex && lastTransition !== 'COMPLETE')) throw new Error('IPC_ORDER_INVALID');
    if (stageIndex === lastStageIndex && lastTransition === 'ENTER'
      && value.transition !== 'COMPLETE' && value.transition !== 'WATCHDOG') throw new Error('IPC_ORDER_INVALID');
    if (stageIndex === lastStageIndex && lastTransition === 'COMPLETE' && value.transition !== 'WATCHDOG') {
      throw new Error('IPC_ORDER_INVALID');
    }
    writeSync(journalDescriptor, `${encoded}\n`);
    fsyncSync(journalDescriptor);
    lastSequence = value.seq;
    lastStage = value.stage;
    lastStageIndex = stageIndex;
    lastTransition = value.transition;
    lastElapsedMs = value.elapsedMs;
    ipcEvents += 1;
    ipcBytes += bytes + 1;
    if (value.transition === 'WATCHDOG') { watchdogSeen = true; failAndStop('CHILD_TIMEOUT', false, target, token); }
    if (value.stage === 'SINK_01_CANARY' && value.transition === 'ENTER') {
      startPhaseTimer(WORKLOAD_DEADLINE_MS, 'WORKLOAD_TIMEOUT', target, token);
    }
    if (value.stage === 'FINAL_VALIDATE' && value.transition === 'COMPLETE') clearPhaseTimer();
    if (value.stage === 'CLEANUP' && value.transition === 'ENTER') {
      startPhaseTimer(CLEANUP_RESERVE_MS, 'CLEANUP_TIMEOUT', target, token);
    }
    if (value.stage === 'CLEANUP' && value.transition === 'COMPLETE') clearPhaseTimer();
    if (value.stage === 'RESULT_WRITE' && value.transition === 'ENTER') {
      startPhaseTimer(RESULT_WRITE_RESERVE_MS, 'RESULT_WRITE_TIMEOUT', target, token);
    }
    if (value.stage === 'RESULT_WRITE' && value.transition === 'COMPLETE') clearPhaseTimer();
  };
  const localTransition = (stage, transition) => recordTransition({
    v: 1, seq: lastSequence + 1, stage, transition, elapsedMs: Date.now() - runnerStartedAt,
  });
  const sendAck = (target, sequence) => new Promise((resolveAck, rejectAck) => {
    const ack = { v: 1, ack: sequence };
    if (Buffer.byteLength(JSON.stringify(ack), 'utf8') > IPC_MAX_MESSAGE_BYTES) return rejectAck(new Error('IPC_ACK_FAILED'));
    target.send(ack, error => error ? rejectAck(new Error('IPC_ACK_FAILED')) : resolveAck());
  });
  const supervise = async ({ entry = fileURLToPath(import.meta.url), args, timeoutMs, expectedStdout,
    expectedStderr = '', ipc = false, timeoutCode, failureCode, cleanupTimeout = false }) => {
    if (currentChild) throw new Error('PROCESS_GROUP_STILL_RUNNING');
    const stdout = [];
    const stderr = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let stdoutChunks = 0;
    let stderrChunks = 0;
    let outputOverflow = false;
    let localTimedOut = false;
    let spawnFailure;
    const remainingGlobal = globalDeadline - Date.now();
    if (remainingGlobal <= 0) throw new Error('RUNNER_TIMEOUT');
    const token = ++childSerial;
    const child = spawn(process.execPath, [entry, ...args], {
      cwd: PACKAGE, detached: process.platform !== 'win32',
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'en_US.UTF-8', ...process.env,
        SINK_ATTEMPT3_TEMP_ROOT: tempRoot, SINK_ATTEMPT3_START_SEQ: String(lastSequence),
        SINK_ATTEMPT3_STARTED_AT: String(runnerStartedAt) },
      stdio: ipc ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'],
    });
    currentChild = child;
    activeChildToken = token;
    currentStop = undefined;
    const capture = (target, chunk, channel) => {
      if (!isActiveChild(child, token)) return;
      const length = chunk.byteLength;
      if (channel === 'stdout') { stdoutBytes += length; stdoutChunks += 1; }
      else { stderrBytes += length; stderrChunks += 1; }
      if (!outputOverflow && ((channel === 'stdout' ? stdoutBytes : stderrBytes) > OUTPUT_MAX_BYTES
        || (channel === 'stdout' ? stdoutChunks : stderrChunks) > OUTPUT_MAX_CHUNKS)) {
        outputOverflow = true;
        failAndStop('RUNTIME_OUTPUT_INVALID', false, child, token);
      }
      const retained = target.reduce((total, value) => total + value.byteLength, 0);
      if (retained <= OUTPUT_MAX_BYTES) target.push(chunk.subarray(0, OUTPUT_MAX_BYTES + 1 - retained));
    };
    child.stdout.on('data', chunk => capture(stdout, chunk, 'stdout'));
    child.stderr.on('data', chunk => capture(stderr, chunk, 'stderr'));
    let childIpcQueue = Promise.resolve();
    if (ipc) child.on('message', value => {
      if (!isActiveChild(child, token)) return;
      childIpcQueue = childIpcQueue.then(() => {
        if (!isActiveChild(child, token)) return undefined;
        recordTransition(value, child, token);
        return sendAck(child, value.seq);
      }).catch(error => {
        if (!isActiveChild(child, token)) return;
        ipcFailure ??= primaryCode(error);
        failAndStop(ipcFailure, false, child, token);
      });
    });
    const timeout = Math.min(timeoutMs, remainingGlobal);
    let exitState = child.exitCode !== null || child.signalCode !== null
      ? { code: child.exitCode, signal: child.signalCode } : undefined;
    let disconnected = !ipc || !child.connected;
    let stdoutEnded = child.stdout.readableEnded;
    let stdoutClosed = child.stdout.closed;
    let stderrEnded = child.stderr.readableEnded;
    let stderrClosed = child.stderr.closed;
    let resolveQuiescence;
    const quiescence = new Promise(resolveChild => { resolveQuiescence = resolveChild; });
    const settle = () => {
      if (exitState && disconnected && stdoutEnded && stdoutClosed && stderrEnded && stderrClosed) {
        resolveQuiescence(exitState);
      }
    };
    child.once('error', error => {
      if (!isActiveChild(child, token)) return;
      spawnFailure = error;
      exitState ??= { code: null, signal: null };
      disconnected = true;
      stdoutEnded = true;
      stderrEnded = true;
      child.stdout.destroy();
      child.stderr.destroy();
      settle();
    });
    child.once('exit', (code, signal) => { if (isActiveChild(child, token)) { exitState = { code, signal }; settle(); } });
    if (ipc) child.once('disconnect', () => { if (isActiveChild(child, token)) { disconnected = true; settle(); } });
    child.stdout.once('end', () => { if (isActiveChild(child, token)) { stdoutEnded = true; settle(); } });
    child.stdout.once('close', () => { if (isActiveChild(child, token)) { stdoutClosed = true; settle(); } });
    child.stderr.once('end', () => { if (isActiveChild(child, token)) { stderrEnded = true; settle(); } });
    child.stderr.once('close', () => { if (isActiveChild(child, token)) { stderrClosed = true; settle(); } });
    settle();
    let timer;
    const deadlineFailure = new Promise((_resolve, rejectDeadline) => {
      timer = setTimeout(() => {
        void (async () => {
          if (!isActiveChild(child, token)) return;
          localTimedOut = true;
          if (timeout === remainingGlobal) runnerTimedOut = true;
          const code = timeout === remainingGlobal ? 'RUNNER_TIMEOUT' : timeoutCode;
          failAndStop(code, cleanupTimeout, child, token);
          try { await stopGroup(child, token); } catch {}
          if (ipc && child.connected) { try { child.disconnect(); } catch {} }
          child.stdout.destroy();
          child.stderr.destroy();
          const drained = await Promise.race([quiescence.then(() => true), delay(250).then(() => false)]);
          if (!drained) transportBlocked = true;
          rejectDeadline(new Error(drained ? code : 'PROCESS_GROUP_STILL_RUNNING'));
        })();
      }, timeout);
    });
    let outcome;
    const transportComplete = quiescence.then(async value => { await childIpcQueue; return value; });
    try { outcome = await Promise.race([transportComplete, deadlineFailure]); }
    finally { if (timer) clearTimeout(timer); }
    await stopGroup(child, token);
    if (!exitState || !disconnected || !stdoutEnded || !stdoutClosed || !stderrEnded || !stderrClosed) {
      throw new Error('RUNTIME_OUTPUT_INVALID');
    }
    if (isActiveChild(child, token)) { currentChild = undefined; activeChildToken = 0; currentStop = undefined; }
    if (spawnFailure) throw new Error(failureCode ?? (cleanupTimeout ? 'FINALIZER_FAILED' : 'RUNTIME_FAILED'));
    const rawOut = Buffer.concat(stdout).toString('utf8');
    const rawErr = Buffer.concat(stderr).toString('utf8');
    const result = { ...outcome, timedOut: localTimedOut, stdout: rawOut, stderr: rawErr,
      stdoutBytes, stderrBytes, stdoutChunks, stderrChunks };
    if (localTimedOut) throw new Error(timeout === remainingGlobal ? 'RUNNER_TIMEOUT' : timeoutCode);
    if (outcome.code !== 0 || outcome.signal !== null) {
      throw new Error(failureCode ?? (cleanupTimeout ? 'FINALIZER_FAILED' : 'RUNTIME_FAILED'));
    }
    if (outputOverflow || stdoutBytes > OUTPUT_MAX_BYTES || stderrBytes > OUTPUT_MAX_BYTES
      || stdoutChunks > OUTPUT_MAX_CHUNKS || stderrChunks > OUTPUT_MAX_CHUNKS) throw new Error('RUNTIME_OUTPUT_INVALID');
    if (rawOut !== expectedStdout || rawErr !== expectedStderr) {
      throw new Error(cleanupTimeout ? 'FINALIZER_FAILED' : 'RUNTIME_OUTPUT_INVALID');
    }
    return result;
  };

  const signalHandler = () => { interrupted = true; failAndStop('INTERRUPTED'); };
  process.once('SIGINT', signalHandler);
  process.once('SIGTERM', signalHandler);
  const globalTimer = setTimeout(() => { runnerTimedOut = true; failAndStop('RUNNER_TIMEOUT'); }, RUNNER_MAXIMUM_MS);

  try {
    if (WORKLOAD_DEADLINE_MS + CLEANUP_RESERVE_MS + RESULT_WRITE_RESERVE_MS !== CHILD_CUTOFF_MS
      || PREFLIGHT_DEADLINE_MS + CHILD_CUTOFF_MS + EXTERNAL_FINALIZATION_MS !== RUNNER_MAXIMUM_MS) {
      throw new Error('CHECKPOINT_FAILED');
    }
    exclusiveWriteSync(LOCK, { attemptId: ATTEMPT_ID, createdAt: new Date().toISOString(), immutable: true,
      automaticRerunAllowed: false });
    mkdirSync(ATTEMPT, { recursive: false, mode: 0o700 });
    fsyncDirectory(CHECKPOINT);
    attemptCreated = true;
    journalDescriptor = openSync(join(ATTEMPT, 'progress.jsonl'), 'wx', 0o600);
    localTransition('PREFLIGHT_HASH', 'ENTER');
    await supervise({ args: ['--preflight-child'], timeoutMs: PREFLIGHT_DEADLINE_MS,
      expectedStdout: 'SINK_ATTEMPT3_PREFLIGHT_READY\n', timeoutCode: 'PREFLIGHT_TIMEOUT',
      failureCode: 'PREFLIGHT_FAILED' });
    const preflightCandidate = JSON.parse(readFileSync(join(tempRoot, 'preflight-candidate.json'), 'utf8'));
    if (preflightCandidate.status !== 'CANDIDATE_READY' || preflightCandidate.attemptId !== ATTEMPT_ID) {
      throw new Error('PREFLIGHT_FAILED');
    }
    atomicJsonSync(join(ATTEMPT, 'candidate-preflight.json'), preflightCandidate);
    localTransition('PREFLIGHT_HASH', 'COMPLETE');

    const runtimeOutcome = await supervise({
      entry: join(PACKAGE, 'tests/saas-worker-sink-attempt3.runtime.ts'),
      args: ['--output', ATTEMPT, '--temp-root', tempRoot, '--attempt-id', ATTEMPT_ID],
      timeoutMs: CHILD_CUTOFF_MS,
      expectedStdout: `${JSON.stringify({ status: 'CANDIDATE_READY', oracles: 9, localSyntheticOnly: true })}\n`,
      timeoutCode: 'CHILD_TIMEOUT', ipc: true,
    });
    childExit = runtimeOutcome.code;
    childSignal = runtimeOutcome.signal;
    childTimedOut = runtimeOutcome.timedOut;
    runtimeOutput = runtimeOutcome.stdout;
    if (ipcFailure) throw new Error(ipcFailure);
    const runtime = JSON.parse(readFileSync(join(ATTEMPT, 'candidate-runtime.json'), 'utf8'));
    validateRuntime(runtime);
    internalCleanup = runtime.cleanup;
    candidatePass = true;
  } catch (error) {
    primaryFailure ??= primaryCode(error);
  } finally {
    finalizationStartedAt = Date.now();
    const finalizationDeadline = Math.min(globalDeadline, finalizationStartedAt + EXTERNAL_FINALIZATION_MS);
    const candidateDeadline = Math.min(finalizationDeadline - COMMIT_PHASE_MS - RED_TERMINAL_RESERVE_MS,
      finalizationStartedAt + CANDIDATE_FINALIZER_MS);
    clearPhaseTimer();
    try { await stopGroup(); }
    catch (error) { cleanupFailure ??= cleanupCode(error); }
    if (currentChild && groupRunning()) cleanupFailure ??= 'PROCESS_GROUP_STILL_RUNNING';
    try {
      const remaining = candidateDeadline - Date.now();
      if (remaining <= 0) throw new Error('FINALIZATION_TIMEOUT');
      await supervise({ args: ['--cleanup-child'], timeoutMs: remaining,
        expectedStdout: 'SINK_ATTEMPT3_CLEANUP_READY\n', timeoutCode: 'FINALIZATION_TIMEOUT',
        failureCode: 'CHECKPOINT_CLEANUP_FAILED', cleanupTimeout: true });
      externalCleanupState = { processGroupStopped: !groupRunning(), runnerTempRootRemoved: !existsSync(tempRoot) };
      if (!externalCleanupState.processGroupStopped) throw new Error('PROCESS_GROUP_STILL_RUNNING');
      if (!externalCleanupState.runnerTempRootRemoved) throw new Error('TEMP_REMOVE_UNCONFIRMED');
    } catch (error) { cleanupFailure ??= cleanupCode(error); }
    try {
      if (journalDescriptor !== undefined) { fsyncSync(journalDescriptor); closeSync(journalDescriptor); journalDescriptor = undefined; }
    } catch (error) { cleanupFailure ??= cleanupCode(error); }

    let candidatesValidated = false;
    const readyForCandidates = candidatePass && !primaryFailure && !cleanupFailure && !runnerTimedOut && !interrupted
      && childExit === 0 && childSignal === null && childTimedOut === false && watchdogSeen === false
      && internalCleanup?.closed === true && internalCleanup?.disposed === true && internalCleanup?.removed === true
      && externalCleanupState.processGroupStopped === true && externalCleanupState.runnerTempRootRemoved === true
      && lastStage === 'RESULT_WRITE' && lastTransition === 'COMPLETE' && ipcEvents === IPC_PASS_EVENTS
      && Date.now() < candidateDeadline;
    if (readyForCandidates) {
      try {
        atomicJsonSync(join(ATTEMPT, 'candidate-supervisor.json'), {
          status: 'CANDIDATE_READY', attemptId: ATTEMPT_ID, exit: childExit, signal: childSignal,
          timedOut: childTimedOut || runnerTimedOut, cleanup: externalCleanupState,
          lastStage, seq: lastSequence, ipcEvents,
          output: { stdoutBytes: Buffer.byteLength(runtimeOutput), stderrBytes: 0 },
        });
        const remaining = candidateDeadline - Date.now();
        if (remaining <= 0) throw new Error('FINALIZATION_TIMEOUT');
        await supervise({ args: ['--finalize-child'], timeoutMs: remaining,
          expectedStdout: 'SINK_ATTEMPT3_FINALIZER_READY\n', timeoutCode: 'FINALIZATION_TIMEOUT',
          failureCode: 'FINALIZER_FAILED', cleanupTimeout: true });
        const candidateEvidence = JSON.parse(readFileSync(join(ATTEMPT, 'candidate-evidence.json'), 'utf8'));
        const candidateResults = JSON.parse(readFileSync(join(ATTEMPT, 'candidate-results.json'), 'utf8'));
        if (candidateEvidence.status !== 'CANDIDATE_READY' || candidateResults.status !== 'CANDIDATE_READY') {
          throw new Error('FINALIZER_FAILED');
        }
        candidatesValidated = true;
      } catch (error) { cleanupFailure ??= cleanupCode(error); }
    }
    let freezeEligible = candidatesValidated && readyForCandidates && !primaryFailure && !cleanupFailure
      && !runnerTimedOut && !interrupted && !currentChild && !currentStop && Date.now() < candidateDeadline;
    if (freezeEligible) {
      try {
        atomicJsonSync(join(ATTEMPT, 'candidate-freeze-authority.json'), {
          status: 'CANDIDATE_FROZEN', attemptId: ATTEMPT_ID, lastStage, seq: lastSequence,
          decision: 'ELIGIBLE_FOR_COMMIT', automaticRerunAllowed: false,
        });
      } catch {
        freezeEligible = false;
        primaryFailure ??= 'COMMIT_FAILED';
      }
    }
    clearTimeout(globalTimer);
    clearPhaseTimer();
    if (!transportBlocked) { currentChild = undefined; currentStop = undefined; }
    process.removeListener('SIGINT', signalHandler);
    process.removeListener('SIGTERM', signalHandler);
    const frozenSignalHandler = () => {};
    process.on('SIGINT', frozenSignalHandler);
    process.on('SIGTERM', frozenSignalHandler);
    decisionFrozen = true;
    let passCommitted = false;
    let commitFailure = null;
    if (freezeEligible) {
      try {
        const commitDeadline = Math.min(finalizationDeadline - RED_TERMINAL_RESERVE_MS, Date.now() + COMMIT_PHASE_MS);
        const remaining = commitDeadline - Date.now();
        if (remaining <= 0) throw new Error('COMMIT_FAILED');
        await supervise({ args: ['--commit-child'], timeoutMs: remaining,
          expectedStdout: 'SINK_ATTEMPT3_COMMIT_READY\n', timeoutCode: 'FINALIZATION_TIMEOUT',
          failureCode: 'COMMIT_FAILED', cleanupTimeout: true });
        const receipt = JSON.parse(readFileSync(join(ATTEMPT, 'pass-receipt.json'), 'utf8'));
        const terminal = JSON.parse(readFileSync(join(ATTEMPT, 'terminal.json'), 'utf8'));
        const committed = ['evidence-manifest.json', 'results.json', 'run.stdout', 'run.stderr', 'terminal.json'];
        if (receipt.status !== 'PASS_COMMITTED' || terminal.status !== 'PASS'
          || terminal.timedOut !== false || terminal.signal !== null
          || terminal.codes?.primaryFailure !== null || terminal.codes?.cleanupFailure !== null
          || committed.some(name => receipt.files?.[name] !== sha256(readFileSync(join(ATTEMPT, name))))) {
          throw new Error('COMMIT_FAILED');
        }
        passCommitted = true;
      } catch { commitFailure = 'COMMIT_FAILED'; }
    }
    const pass = freezeEligible && passCommitted;
    if (!pass && !primaryFailure) primaryFailure = commitFailure ?? (runnerTimedOut ? 'RUNNER_TIMEOUT' : 'CHECKPOINT_FAILED');

    if (attemptCreated && !pass) {
      const terminal = {
        status: 'RED', attemptId: ATTEMPT_ID, lastStage, seq: lastSequence,
        exit: childExit, signal: childSignal, timedOut: childTimedOut || runnerTimedOut,
        cleanup: { internal: internalCleanup, external: externalCleanupState },
        codes: { primaryFailure, cleanupFailure },
        automaticRerunAllowed: false,
      };
      try {
        atomicJsonSync(join(ATTEMPT, 'candidate-terminal-red.json'), terminal);
        const remaining = finalizationDeadline - Date.now();
        if (remaining <= 0) throw new Error('FINALIZATION_TIMEOUT');
        await supervise({ args: ['--terminal-child'], timeoutMs: remaining,
          expectedStdout: 'SINK_ATTEMPT3_TERMINAL_RED_READY\n', timeoutCode: 'FINALIZATION_TIMEOUT',
          failureCode: 'TERMINAL_WRITE_FAILED', cleanupTimeout: true });
      } catch (error) {
        process.exitCode = 1;
        const fallback = {
          status: 'RED', attemptId: ATTEMPT_ID, code: 'TERMINAL_WRITE_FAILED',
          primaryFailure: primaryFailure ?? 'CHECKPOINT_FAILED', cleanupFailure: cleanupFailure ?? cleanupCode(error),
          terminalPresent: existsSync(join(ATTEMPT, 'terminal.json')),
        };
        try { quarantinePassArtifacts(); } catch {}
        try { atomicJsonSync(join(ATTEMPT, 'terminal-write-failure.json'), fallback); } catch {}
      }
    }
    process.removeListener('SIGINT', frozenSignalHandler);
    process.removeListener('SIGTERM', frozenSignalHandler);
    if (!pass) process.exitCode = 1;
    else process.stdout.write('SINK_ATTEMPT3_PASS\n');
  }
}
