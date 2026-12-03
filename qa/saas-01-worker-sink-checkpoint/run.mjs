import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, open, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ATTEMPT_ID = 'attempt-2';
const CHECKPOINT = dirname(fileURLToPath(import.meta.url));
const PACKAGE = resolve(CHECKPOINT, '../..');
const ATTEMPT = join(CHECKPOINT, ATTEMPT_ID);
const LOCK = join(CHECKPOINT, `.${ATTEMPT_ID}.lock`);
const RUNTIME_TIMEOUT_MS = 45_000;
const CHILD_TOTAL_DEADLINE_MS = 38_000;
const WORKLOAD_DEADLINE_MS = 31_000;
const CLEANUP_RESERVE_MS = 5_000;
const RESULT_WRITE_RESERVE_MS = 2_000;
const TERMINATION_GRACE_MS = 1_000;
const FAILURE_CODES = new Set([
  'SINK_BUDGET_HIERARCHY_INVALID',
  'SINK_PROCESS_GROUP_STILL_RUNNING', 'SINK_RUNNER_TEMP_REMOVE_UNCONFIRMED', 'SINK_RUN_TIMEOUT',
  'SINK_RUNTIME_FAILED', 'SINK_RUNTIME_OUTPUT_REJECTED', 'SINK_RESULT_INVALID', 'SINK_ARTIFACT_DRIFT',
]);
const STATIC_FILES = [
  'package.json', 'package-lock.json',
  'tests/helpers/saas-worker-sink-fixture.mjs', 'tests/saas-worker-sink.runtime.ts',
  'qa/saas-01-worker-sink-checkpoint/run.mjs',
  'qa/saas-01-worker-sink-checkpoint/ATTEMPT-2-PREFLIGHT.md',
  'qa/saas-01-worker-sink-checkpoint/attempt-2-preflight.json',
];
const LOADED_TREES = ['dist/server', 'dist/client', 'drizzle'];
const sha256 = value => createHash('sha256').update(value).digest('hex');
const exists = path => stat(path).then(() => true, error => error?.code === 'ENOENT' ? false : Promise.reject(error));
let activeStage = 'LOCK';
let attemptCreated = false;
let child;
let tempRoot;
let asynchronousStopFailure;

async function exclusive(path, value) {
  const handle = await open(path, 'wx', 0o600);
  try {
    await handle.writeFile(typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`);
    await handle.sync();
  } finally { await handle.close(); }
}

async function addFile(manifest, name) {
  const path = join(PACKAGE, name);
  const info = await stat(path);
  if (!info.isFile() || info.size < 1) throw new Error('SINK_PREFLIGHT_FILE_INVALID');
  manifest[name] = { sha256: sha256(await readFile(path)), bytes: info.size };
}

async function addTree(manifest, rootName, directory = join(PACKAGE, rootName)) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error('SINK_PREFLIGHT_SYMLINK_FORBIDDEN');
    if (entry.isDirectory()) await addTree(manifest, rootName, path);
    else if (entry.isFile()) await addFile(manifest, relative(PACKAGE, path));
    else throw new Error('SINK_PREFLIGHT_ENTRY_INVALID');
  }
}

async function artifactManifest() {
  const files = {};
  for (const name of STATIC_FILES) await addFile(files, name);
  for (const name of LOADED_TREES) await addTree(files, name);
  return Object.fromEntries(Object.entries(files).sort(([left], [right]) => left.localeCompare(right)));
}

async function packageVersion(name) {
  const path = join(PACKAGE, 'node_modules', name, 'package.json');
  const bytes = await readFile(path);
  const value = JSON.parse(bytes.toString('utf8'));
  if (typeof value.version !== 'string' || !value.version) throw new Error('SINK_RUNTIME_VERSION_INVALID');
  return { version: value.version, packageJsonSha256: sha256(bytes) };
}

function manifestDigest(manifest) { return sha256(JSON.stringify(manifest)); }
function sameManifest(before, after) { return JSON.stringify(before) === JSON.stringify(after); }
function sanitizedFailureCode(error) {
  const code = error instanceof Error ? error.message : '';
  return FAILURE_CODES.has(code) ? code : 'SINK_CHECKPOINT_FAILED';
}

function killGroup(signal) {
  if (!child?.pid) return;
  try {
    if (process.platform === 'win32') child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch (error) {
    if (error?.code !== 'ESRCH') throw error;
  }
}

function groupRunning() {
  if (!child?.pid) return false;
  if (process.platform === 'win32') return child.exitCode === null && child.signalCode === null;
  try { process.kill(-child.pid, 0); return true; }
  catch (error) {
    if (error?.code === 'ESRCH') return false;
    throw error;
  }
}

async function stopGroup() {
  if (!groupRunning()) return;
  killGroup('SIGTERM');
  let deadline = Date.now() + TERMINATION_GRACE_MS;
  while (groupRunning() && Date.now() < deadline) await new Promise(resolveWait => setTimeout(resolveWait, 10));
  if (groupRunning()) killGroup('SIGKILL');
  deadline = Date.now() + TERMINATION_GRACE_MS;
  while (groupRunning() && Date.now() < deadline) await new Promise(resolveWait => setTimeout(resolveWait, 10));
  if (groupRunning()) throw new Error('SINK_PROCESS_GROUP_STILL_RUNNING');
}

async function externalCleanup() {
  let stopError;
  try { await stopGroup(); } catch (error) { stopError = error; }
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
  const removed = !tempRoot || !(await exists(tempRoot));
  if (!removed) throw new Error('SINK_RUNNER_TEMP_REMOVE_UNCONFIRMED');
  const processGroupStopped = !groupRunning();
  if (!processGroupStopped) throw new Error('SINK_PROCESS_GROUP_STILL_RUNNING');
  if (stopError) throw stopError;
  return { processGroupStopped, runnerTempRootRemoved: removed };
}

async function sanitizedRuntimeFailureStage() {
  const path = join(ATTEMPT, 'runtime-failure.json');
  if (!(await exists(path))) return activeStage;
  try {
    const value = JSON.parse(await readFile(path, 'utf8'));
    return typeof value.stage === 'string' && /^(?:BOOT|EGRESS-CANARY|SINK-0[1-9]|CLEANUP)$/.test(value.stage) ? value.stage : activeStage;
  } catch { return activeStage; }
}

async function main() {
  if (WORKLOAD_DEADLINE_MS + CLEANUP_RESERVE_MS + RESULT_WRITE_RESERVE_MS !== CHILD_TOTAL_DEADLINE_MS
    || CHILD_TOTAL_DEADLINE_MS >= RUNTIME_TIMEOUT_MS) throw new Error('SINK_BUDGET_HIERARCHY_INVALID');
  await mkdir(CHECKPOINT, { recursive: true });
  await exclusive(LOCK, { attemptId: ATTEMPT_ID, createdAt: new Date().toISOString(), immutable: true });
  await mkdir(ATTEMPT, { recursive: false, mode: 0o700 });
  attemptCreated = true;
  activeStage = 'PREFLIGHT';
  const before = await artifactManifest();
  const versions = {
    node: process.version,
    miniflare: await packageVersion('miniflare'),
    workerd: await packageVersion('workerd'),
  };
  tempRoot = await mkdtemp(join(tmpdir(), 'folego-worker-sink-attempt2-'));
  await chmod(tempRoot, 0o700);

  activeStage = 'RUNTIME';
  const stdout = [], stderr = [];
  child = spawn(process.execPath, ['tests/saas-worker-sink.runtime.ts', '--output', ATTEMPT, '--temp-root', tempRoot, '--attempt-id', ATTEMPT_ID], {
    cwd: PACKAGE,
    detached: process.platform !== 'win32',
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin', TMPDIR: tempRoot, LANG: 'en_US.UTF-8' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', chunk => stdout.push(chunk));
  child.stderr.on('data', chunk => stderr.push(chunk));
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void stopGroup().catch(error => { asynchronousStopFailure = sanitizedFailureCode(error); });
  }, RUNTIME_TIMEOUT_MS);
  const exitCode = await new Promise((resolveExit, rejectExit) => {
    child.once('error', rejectExit);
    child.once('exit', code => resolveExit(code ?? 1));
  });
  clearTimeout(timer);
  const rawOut = Buffer.concat(stdout).toString('utf8');
  const rawErr = Buffer.concat(stderr).toString('utf8');
  if (timedOut || exitCode !== 0) {
    await exclusive(join(ATTEMPT, 'run.stdout'), '');
    await exclusive(join(ATTEMPT, 'run.stderr'), 'SINK_RUNTIME_RED\n');
    activeStage = await sanitizedRuntimeFailureStage();
    throw new Error(timedOut ? 'SINK_RUN_TIMEOUT' : 'SINK_RUNTIME_FAILED');
  }
  const expectedOut = `${JSON.stringify({ status: 'PASS', oracles: 9, localSyntheticOnly: true })}\n`;
  if (rawOut !== expectedOut || rawErr !== '') {
    await exclusive(join(ATTEMPT, 'run.stdout'), '');
    await exclusive(join(ATTEMPT, 'run.stderr'), 'SINK_RUNTIME_OUTPUT_REJECTED\n');
    throw new Error('SINK_RUNTIME_OUTPUT_REJECTED');
  }
  await exclusive(join(ATTEMPT, 'run.stdout'), expectedOut);
  await exclusive(join(ATTEMPT, 'run.stderr'), '');

  activeStage = 'VERIFY';
  const runtimePath = join(ATTEMPT, 'runtime-result.json');
  const runtimeBytes = await readFile(runtimePath);
  const runtime = JSON.parse(runtimeBytes.toString('utf8'));
  if (runtime.status !== 'PASS' || runtime.attemptId !== ATTEMPT_ID
    || runtime.oracles?.filter(item => /^SINK-0[1-9]$/.test(item.id)).length !== 9
    || runtime.oracles?.some(item => item.status !== 'PASS')
    || runtime.cleanup?.closed !== true || runtime.cleanup?.disposed !== true || runtime.cleanup?.removed !== true
    || runtime.controls?.egress?.attempts !== 1 || runtime.controls?.egress?.denied !== 1 || runtime.controls?.egress?.canary !== 1
    || runtime.budgets?.time?.parentProcessMaximumMs !== RUNTIME_TIMEOUT_MS
    || runtime.budgets?.time?.childTotalMaximumMs !== CHILD_TOTAL_DEADLINE_MS
    || runtime.budgets?.time?.workloadMaximumMs !== WORKLOAD_DEADLINE_MS
    || runtime.budgets?.time?.cleanupReserveMs !== CLEANUP_RESERVE_MS
    || runtime.budgets?.time?.resultWriteReserveMs !== RESULT_WRITE_RESERVE_MS
    || runtime.budgets?.time?.parentMarginMs !== RUNTIME_TIMEOUT_MS - CHILD_TOTAL_DEADLINE_MS) {
    throw new Error('SINK_RESULT_INVALID');
  }

  activeStage = 'CLEANUP';
  const cleanup = await externalCleanup();
  if (cleanup.processGroupStopped !== true || cleanup.runnerTempRootRemoved !== true) throw new Error('SINK_PROCESS_GROUP_STILL_RUNNING');
  if (asynchronousStopFailure) throw new Error(asynchronousStopFailure);
  const after = await artifactManifest();
  const drift = !sameManifest(before, after);
  if (drift) throw new Error('SINK_ARTIFACT_DRIFT');
  activeStage = 'EVIDENCE';
  await exclusive(join(ATTEMPT, 'evidence-manifest.json'), {
    attemptId: ATTEMPT_ID, generatedAt: new Date().toISOString(), versions,
    before: { digest: manifestDigest(before), files: before },
    after: { digest: manifestDigest(after), files: after },
    drift, cleanup,
  });
  await exclusive(join(ATTEMPT, 'results.json'), {
    status: 'PASS', decision: 'PASS_LOCAL_SYNTHETIC', attemptId: ATTEMPT_ID,
    scope: 'SAAS-01 AC11/T10 compiled Worker sink only', localSyntheticOnly: true,
    externalRuntimeValidated: false, productionValidated: false, oracles: 9,
    zeroFailSkipTodoCancel: true, runtimeResultSha256: sha256(runtimeBytes),
    sourceManifestSha256: manifestDigest(before), artifactDrift: drift, cleanup,
    limitations: [
      'No external Sites, staging, production, browser, H5, WebKit or H6 execution.',
      'This checkpoint proves only the immutable local attempt and does not prove provider retention or production delivery.',
    ],
  });
}

const signalHandler = () => {
  void stopGroup().catch(error => { asynchronousStopFailure = sanitizedFailureCode(error); });
};
process.once('SIGINT', signalHandler);
process.once('SIGTERM', signalHandler);

main().catch(async error => {
  const failureStage = await sanitizedRuntimeFailureStage().catch(() => activeStage);
  let failureCode = asynchronousStopFailure ?? sanitizedFailureCode(error);
  const cleanup = await externalCleanup().catch(cleanupError => {
    const cleanupCode = sanitizedFailureCode(cleanupError);
    if (cleanupCode !== 'SINK_CHECKPOINT_FAILED') failureCode = cleanupCode;
    return { processGroupStopped: false, runnerTempRootRemoved: false };
  });
  if (attemptCreated) {
    await exclusive(join(ATTEMPT, 'failure.json'), {
      status: 'RED', attemptId: ATTEMPT_ID, stage: failureStage,
      code: failureCode, sanitized: true, cleanup,
    }).catch(() => {});
  }
  process.stderr.write('SINK_CHECKPOINT_RED\n');
  process.exitCode = 1;
}).finally(() => {
  process.removeListener('SIGINT', signalHandler);
  process.removeListener('SIGTERM', signalHandler);
});
