// EXECUTABLE CHECKPOINT. Static preparation never imports or invokes this entrypoint.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, realpathSync, lstatSync, readdirSync,
  renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUDGETS, CAPS, createLifecycle, lifecycleEvent, lifecycleOutcome, createProtocol,
  protocolEvent, acknowledge, candidateEligible, committedPass, messageBytes, createCallbackGuard, ownerPassEligible, drainQueue, reviewApprovalMatches } from './attempt4-supervisor.mjs';

const CHECKPOINT = dirname(fileURLToPath(import.meta.url)), PACKAGE = resolve(CHECKPOINT, '../..');
const ATTEMPT = join(CHECKPOINT, 'attempt-4'), LOCK = join(CHECKPOINT, '.attempt-4.lock');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms));
const marker = name => `SINK_ATTEMPT4_${name}_READY\n`;
const runtimeMarker = `${JSON.stringify({ status: 'CANDIDATE_READY', oracles: 9, localSyntheticOnly: true })}\n`;
const startedAt = Number(process.env.SINK_ATTEMPT4_OWNER_STARTED_AT) || Date.now();
const startedMono = BigInt(process.env.SINK_ATTEMPT4_OWNER_MONO || process.hrtime.bigint().toString());
const clock = () => startedAt + Number((process.hrtime.bigint() - startedMono) / 1_000_000n);
const ownerId = process.env.SINK_ATTEMPT4_OWNER_ID || randomUUID();
const ownerDeadline = startedAt + BUDGETS.global;
const globalDeadline = ownerDeadline - (process.argv[2] === '--owned-coordinator' ? 3_000 : 0);
let protocol = createProtocol(), ipcQueue = Promise.resolve(), token = 0, activeToken = 0;
let controlEvents = 0, controlBytes = 0, journalFd, diagnosticFd, controlFd;
let activeStage = 'PREFLIGHT_HASH', primaryFailure = null, cleanupFailure = null;
let primaryStageFailure = null;
let activeAbort, phaseTimer, phaseDeadline, workloadDeadline;
const outcomes = [], cleanupOperations = [];

function syncDirectory(path) { const fd = openSync(path, 'r'); try { fsyncSync(fd); } finally { closeSync(fd); } }
function exclusive(path, value) {
  const bytes = typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`;
  const fd = openSync(path, 'wx', 0o600);
  try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
  syncDirectory(dirname(path));
}
function atomic(path, value) {
  if (existsSync(path)) throw Error('ARTIFACT_EXISTS');
  const temporary = join(dirname(path), `.${randomUUID()}.tmp`);
  exclusive(temporary, value); renameSync(temporary, path); syncDirectory(dirname(path));
}
const relativeCheckpoint = 'qa/saas-01-worker-sink-checkpoint/';
const sealName = `${relativeCheckpoint}attempt-4-execution-seal.json`;
const reviewNames = ['attempt-4-architecture-review.json', 'attempt-4-remediation-architecture-review.json',
  'attempt-4-remediation-qa-review.json'].map(name => `${relativeCheckpoint}${name}`);
const sourceNames = ['attempt-4-source-baseline.json', 'attempt-4-remediation-baseline.json', 'attempt4-supervisor.mjs',
  'attempt4-private-request.mjs', 'run-attempt-4.mjs', 'ATTEMPT-4-PREFLIGHT.md', 'attempt-4-preflight.json',
  'attempt-4-static-results.json'].map(name => `${relativeCheckpoint}${name}`).concat([
  'tests/helpers/saas-worker-sink-attempt4-fixture.mjs', 'tests/saas-worker-sink-attempt4.runtime.ts',
  'tests/saas-worker-sink-attempt4-supervisor.test.ts', 'tests/saas-worker-sink-attempt4-private-request.test.ts']).sort();
const evidenceNames = ['candidate-runtime.json', 'candidate-preflight.json', 'candidate-supervisor.json', 'progress.jsonl',
  'diagnostics.jsonl', 'supervisor-diagnostics.jsonl', 'supervision.json', 'candidate-freeze-request.json',
  'candidate-validation.json', 'candidate-finalization.json', 'candidate-freeze-authority.json'];
const committedNames = ['evidence-manifest.json', 'results.json', 'run.stdout', 'run.stderr', 'terminal.json'];
const canonical = value => JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, entry]) => {
  if (Object.keys(entry ?? {}).sort().join(',') !== 'bytes,sha256' || !Number.isSafeInteger(entry.bytes)
    || entry.bytes < 1 || !/^[0-9a-f]{64}$/.test(entry.sha256)) throw Error('SEAL_ENTRY_INVALID');
  return [name, { sha256: entry.sha256, bytes: entry.bytes }];
})));
function currentManifest() {
  const baseline = json(join(CHECKPOINT, 'attempt-4-source-baseline.json'));
  const remediation = json(join(CHECKPOINT, 'attempt-4-remediation-baseline.json'));
  const preflight = json(join(CHECKPOINT, 'attempt-4-preflight.json'));
  const resolvePackage = createRequire(join(PACKAGE, 'package.json'));
  const mfEntry = resolvePackage.resolve('miniflare'), fromMf = createRequire(mfEntry);
  const workerdModule = fromMf.resolve('workerd'), fromWorkerd = createRequire(workerdModule);
  if (realpathSync(mfEntry) !== resolve(PACKAGE, baseline.resolvedDependencies.miniflareEntry)
    || realpathSync(fromMf.resolve('undici')) !== resolve(PACKAGE, remediation.transportResolution.undiciMain)
    || realpathSync(workerdModule) !== resolve(PACKAGE, baseline.resolvedDependencies.workerdModule)
    || process.platform !== 'darwin' || process.arch !== 'arm64'
    || realpathSync(fromWorkerd.resolve('@cloudflare/workerd-darwin-arm64/bin/workerd')) !== resolve(PACKAGE, baseline.resolvedDependencies.workerdExecutable)
    || process.env.MINIFLARE_WORKERD_PATH) throw Error('EXECUTABLE_RESOLUTION_DRIFT');
  if (preflight.finalSeal.path !== sealName
    || [...preflight.finalSeal.exactReviewPaths].sort().join(',') !== [...reviewNames].sort().join(',')
    || [...preflight.executionSourcePaths].sort().join(',') !== sourceNames.join(',')) throw Error('SEAL_CONTRACT_DRIFT');
  const sealPath = resolve(PACKAGE, sealName);
  if (!existsSync(sealPath)) throw Error('EXECUTION_UNSEALED');
  const seal = json(sealPath);
  if (seal.status !== 'SEALED' || seal.attemptId !== 'attempt-4' || seal.executionAuthorizable !== true
    || Object.keys(seal.reviews ?? {}).sort().join(',') !== [...reviewNames].sort().join(',')
    || Object.keys(seal.sourceInputs ?? {}).sort().join(',') !== sourceNames.join(',')) throw Error('EXECUTION_UNSEALED');
  const sourceFreezeSha256 = sha(canonical(seal.sourceInputs)), reviewSetSha256 = sha(canonical(seal.reviews));
  const authorization = seal.ownerAuthorization;
  if (!authorization || authorization.explicit !== true || authorization.oneShot !== true
    || authorization.command !== 'node qa/saas-01-worker-sink-checkpoint/run-attempt-4.mjs'
    || authorization.sourceFreezeSha256 !== sourceFreezeSha256 || authorization.reviewSetSha256 !== reviewSetSha256
    || typeof authorization.receiptReference !== 'string' || !/^[a-zA-Z0-9:_-]{1,128}$/.test(authorization.receiptReference)) throw Error('OWNER_AUTHORIZATION_MISSING');
  if (seal.reviews[reviewNames[0]]?.sha256 !== remediation.preparedFilesAndReview[reviewNames[0]].sha256) throw Error('HISTORICAL_REVIEW_DRIFT');
  const entries = { ...baseline.files, ...remediation.transportSourceFiles, ...seal.sourceInputs, ...seal.reviews };
  const actual = {};
  for (const name of Object.keys(entries).sort()) {
    const path = resolve(PACKAGE, name), bytes = readFileSync(path), expected = entries[name];
    if (expected.resolvedPath !== undefined && (realpathSync(path) !== resolve(PACKAGE, expected.resolvedPath)
      || lstatSync(path).isSymbolicLink() !== expected.symbolicLink)) throw Error('RESOLUTION_DRIFT');
    actual[name] = { sha256: sha(bytes), bytes: bytes.length };
    if (actual[name].sha256 !== expected.sha256 || bytes.length !== expected.bytes) throw Error('ARTIFACT_DRIFT');
  }
  // Reviews bind the non-recursive source-input digest; the seal then binds exact
  // review bytes. The seal never hashes itself and is never auto-created here.
  for (const [index, role] of ['Architect', 'QA'].entries()) {
    const review = json(resolve(PACKAGE, reviewNames[index + 1]));
    if (!reviewApprovalMatches({ review, role, sourceFreezeSha256 })) throw Error('REVIEW_NOT_APPROVED');
  }
  // No wildcard report exclusion. Every source/dependency tree is closed; only the
  // exact immutable lock and owned result directory are outside this source freeze.
  const scan = directory => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name), name = relative(PACKAGE, path);
      if (path === ATTEMPT && entry.isDirectory()) continue;
      if (path === LOCK && entry.isFile()) continue;
      if (entry.isDirectory()) scan(path);
      else if (!entry.isFile() || (!Object.hasOwn(entries, name) && name !== sealName)) throw Error('INVENTORY_DRIFT');
    }
  };
  for (const tree of [...baseline.selection.trees, ...baseline.dependencyTrees, 'node_modules/undici']) {
    if (existsSync(resolve(PACKAGE, tree))) scan(resolve(PACKAGE, tree));
  }
  const sealBytes = readFileSync(sealPath);
  actual[sealName] = { sha256: sha(sealBytes), bytes: sealBytes.length };
  return actual;
}

function persistProtocol(value) {
  const next = protocolEvent(protocol, value, messageBytes(value));
  if (next.failure) { protocol = next; throw Error('IPC_INVALID'); }
  if (next.events + controlEvents + CAPS.ownerFrames > CAPS.events || next.totalBytes + controlBytes + CAPS.ownerFrames * CAPS.eventBytes > CAPS.totalBytes) throw Error('IPC_OVERFLOW');
  const fd = value.channel === 'progress' ? journalFd : diagnosticFd;
  writeSync(fd, `${JSON.stringify(value)}\n`); fsyncSync(fd);
  protocol = acknowledge(next, value.channel, value.seq, true);
  if (value.channel === 'progress') activeStage = value.stage;
}
function control(kind, code, operation = 'NOT_APPLICABLE') {
  if (!['DEADLINE', 'FAILURE', 'CLEANUP', 'TERMINAL', 'FINALIZATION'].includes(kind)
    || !['NONE', 'PHASE_TIMEOUT', 'CHILD_TIMEOUT', 'RUNNER_TIMEOUT', 'IPC_INVALID', 'WORKLOAD_FAILED', 'CLEANUP_FAILED'].includes(code)
    || !['NOT_APPLICABLE', 'STOP_GROUP', 'REMOVE_TEMP'].includes(operation)) throw Error('CONTROL_SCHEMA_INVALID');
  const value = { v: 1, channel: 'supervisor', seq: controlEvents + 1, kind, code, operation,
    stage: activeStage, elapsedMs: clock() - startedAt, ack: 'NOT_APPLICABLE_LOCAL_FSYNC' };
  const bytes = messageBytes(value);
  if (controlEvents >= CAPS.terminalReserve || bytes > CAPS.eventBytes
    || protocol.events + controlEvents + 1 + CAPS.ownerFrames > CAPS.events || protocol.totalBytes + controlBytes + bytes + 1 + CAPS.ownerFrames * CAPS.eventBytes > CAPS.totalBytes) throw Error('CONTROL_OVERFLOW');
  writeSync(controlFd, `${JSON.stringify(value)}\n`); fsyncSync(controlFd); controlEvents++; controlBytes += bytes + 1;
}
function remaining(maximum, deadline) { const value = Math.min(maximum, deadline - clock()); if (value <= 0) throw Error('DEADLINE_EXPIRED_NO_SPAWN'); return value; }

function groupRunning(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code !== 'ESRCH'; }
}
function sanitizedEnv(extra) {
  const selected = Object.fromEntries(['PATH', 'TMPDIR', 'SYSTEMROOT', 'WINDIR'].filter(key => process.env[key]).map(key => [key, process.env[key]]));
  return { ...selected, CI: '1', NO_COLOR: '1', WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false',
    FOLEGO_CANDIDATE_HOME: join(PACKAGE, '.sanitized-home'), XDG_CONFIG_HOME: join(PACKAGE, '.sanitized-home/config'),
    XDG_CACHE_HOME: join(PACKAGE, '.sanitized-home/cache'), ...extra };
}

// Adapter owns I/O; model above owns outcome classification. No expected failure throws away lifecycle.
async function supervise({ entry, args, expectedStdout, expectedStderr = '', maximumMs, ipc = false, tempRoot }) {
  if (!(maximumMs > 0) || clock() >= globalDeadline) return { status: 'RED', failure: 'DEADLINE_EXPIRED_NO_SPAWN', directChildStopped: true, scope: 'SHARED_OUTER_GROUP' };
  const childToken = ++token; activeToken = childToken;
  let state = createLifecycle(childToken, 'SHARED_OUTER_GROUP'), child, settled = false, finishing = false, stopPromise;
  const guard = createCallbackGuard(childToken, () => activeToken);
  const event = value => { if (guard.accept('queue')) state = lifecycleEvent(state, { ...value, token: childToken }); };
  const stdout = [], stderr = [], timers = [];
  let ingressEvents = 0, ingressBytes = 0;
  const live = kind => guard.accept(kind ?? 'queue') && !settled;
  const signal = name => {
    if (!guard.accept('termination') || !child?.pid || !groupRunning(child.pid)) return;
    event({ kind: 'termination', signal: name, state: 'ENTER' });
    try { process.kill(child.pid, name); event({ kind: 'termination', signal: name, state: 'OBSERVED' }); }
    catch { event({ kind: 'termination', signal: name, state: 'NOT_OBSERVED' }); }
  };
  const stop = () => stopPromise ??= (async () => {
    signal('SIGTERM');
    const limit = Math.min(globalDeadline, clock() + 2_000);
    while (child?.pid && groupRunning(child.pid) && clock() < limit) await delay(25);
    if (child?.pid && groupRunning(child.pid)) signal('SIGKILL');
    const killLimit = Math.min(globalDeadline, clock() + 250);
    while (child?.pid && groupRunning(child.pid) && clock() < killLimit) await delay(10);
    if (!groupRunning(child?.pid)) event({ kind: 'directChildStopped' });
  })();
  const expire = (origin, deadlineMs, phase = activeStage) => {
    if (!live()) return;
    event({ kind: 'timeout', origin, phase, elapsedMs: clock() - startedAt, deadlineMs: deadlineMs - startedAt, action: 'TERMINATE_CHILD' });
    if (phase === 'CLEANUP') cleanupFailure ??= { operation: 'DISPOSE_AND_REMOVE', code: 'CLEANUP_TIMEOUT' };
    primaryFailure ??= origin === 'globalDeadline' ? 'RUNNER_TIMEOUT' : origin === 'childCutoff' ? 'CHILD_TIMEOUT' : 'PHASE_TIMEOUT';
    try { control('DEADLINE', primaryFailure); } catch { primaryFailure ??= 'DIAGNOSTIC_FAILED'; }
    void stop();
  };
  activeAbort = source => {
    if (!live('termination')) return;
    event({ kind: 'interruption', source, action: 'TERMINATE_CHILD', elapsedMs: clock() - startedAt });
    primaryFailure ??= 'INTERRUPTED'; void stop();
  };
  const promise = new Promise(resolveOutcome => {
    const finish = async () => {
      if (finishing || !guard.accept('finish')) return;
      finishing = true; for (const timer of timers) clearTimeout(timer);
      clearTimeout(phaseTimer);
      const drained = await drainQueue({ queue: ipcQueue, maximumMs: Math.min(5_000, globalDeadline - clock()), schedule: setTimeout, cancel: clearTimeout });
      if (drained) event({ kind: 'queueDrained' });
      await stop();
      if (!ipc || !child?.connected) event({ kind: 'disconnected' });
      const outputValid = Buffer.concat(stdout).toString('utf8') === expectedStdout
        && Buffer.concat(stderr).toString('utf8') === expectedStderr;
      settled = true; guard.seal();
      const outcome = lifecycleOutcome(state, outputValid);
      outcomes.push(outcome); if (activeToken === childToken) { activeToken = 0; activeAbort = undefined; }
      resolveOutcome(outcome);
    };
    try {
      child = spawn(process.execPath, [entry, ...args], { cwd: PACKAGE, detached: false,
        env: sanitizedEnv({ SINK_ATTEMPT4_TEMP_ROOT: tempRoot, SINK_ATTEMPT4_STARTED_AT: String(startedAt),
          SINK_ATTEMPT4_START_SEQ: String(protocol.progress.length), SINK_ATTEMPT4_MONOTONIC_ORIGIN: startedMono.toString(), SINK_ATTEMPT4_INTERNAL: 'OWNING_SUPERVISOR', SINK_ATTEMPT4_OWNER_STARTED_AT: String(startedAt),
          SINK_ATTEMPT4_OWNER_MONO: startedMono.toString(), SINK_ATTEMPT4_OWNER_ID: ownerId, SINK_ATTEMPT4_CHILD_DEADLINE: String(Math.min(clock() + maximumMs, globalDeadline)) }),
        stdio: ipc ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'] });
      if (child.pid) event({ kind: 'spawn', pid: child.pid });
      for (const channel of ['stdout', 'stderr']) {
        const stream = child[channel], chunks = channel === 'stdout' ? stdout : stderr;
        stream.on('data', chunk => {
          if (!live('data')) return; event({ kind: 'output', channel, bytes: chunk.byteLength });
          const retained = chunks.reduce((sum, value) => sum + value.length, 0);
          if (retained < CAPS.outputBytes + 1) chunks.push(chunk.subarray(0, CAPS.outputBytes + 1 - retained));
          if (state.primaryFailure === 'OUTPUT_OVERFLOW') void stop();
        });
        stream.once('error', () => { if (!live('streamError')) return; event({ kind: 'failure', code: 'OUTPUT_INVALID' }); void stop(); });
        stream.once('end', () => { if (live('end')) event({ kind: `${channel}End` }); });
        stream.once('close', () => { if (live('streamClose')) event({ kind: `${channel}Close` }); });
      }
      child.once('error', () => { if (!live('error')) return; event({ kind: 'spawnError' }); });
      child.once('exit', (code, childSignal) => { if (live('exit')) event({ kind: 'exit', code, signal: childSignal }); });
      child.once('disconnect', () => { if (live('disconnect')) event({ kind: 'disconnected' }); });
      child.once('close', () => { if (live('close')) void finish(); });
      if (ipc) child.on('message', value => {
        if (!live('message')) return;
        ingressEvents++; ingressBytes += messageBytes(value);
        if (ingressEvents > CAPS.events || messageBytes(value) > CAPS.eventBytes || ingressBytes > CAPS.totalBytes) {
          event({ kind: 'failure', code: 'IPC_INVALID' }); primaryFailure ??= 'IPC_OVERFLOW'; void stop(); return;
        }
        ipcQueue = ipcQueue.then(async () => {
          if (!live()) return;
          persistProtocol(value);
          if (value.channel === 'diagnostic' && value.kind === 'STAGE_FAILED') {
            primaryStageFailure ??= { stage: value.stage, code: value.code }; primaryFailure ??= 'RUNTIME_STAGE_FAILURE';
          }
          if (value.channel === 'diagnostic' && value.kind === 'CLEANUP_OPERATION' && value.code === 'CLEANUP_FAILED') {
            cleanupFailure ??= { operation: 'DISPOSE_AND_REMOVE', code: 'CLEANUP_FAILED' };
          }
          if (value.channel === 'diagnostic' && value.kind === 'DEADLINE') {
            event({ kind: 'timeout', origin: value.origin, phase: value.stage, elapsedMs: value.elapsedMs, deadlineMs: value.deadlineMs, action: value.action });
            if (value.origin === 'childCutoff') void stop();
          }
          if (value.channel === 'progress' && value.transition === 'ENTER') {
            if (value.stage === 'SINK_01_CANARY') workloadDeadline ??= clock() + BUDGETS.workload;
            if (value.stage === 'CLEANUP') phaseDeadline = Math.min(clock() + BUDGETS.cleanup, globalDeadline);
            else if (value.stage === 'RESULT_WRITE') phaseDeadline = Math.min(clock() + BUDGETS.resultWrite, globalDeadline);
            else phaseDeadline = workloadDeadline;
            if (phaseDeadline) { clearTimeout(phaseTimer); phaseTimer = setTimeout(() => expire('phaseDeadline', phaseDeadline, activeStage), Math.max(0, phaseDeadline - clock())); }
          }
          await new Promise((resolveAck, rejectAck) => {
            if (!child.connected) { rejectAck(Error('IPC_INVALID')); return; }
            const ackTimer = setTimeout(() => { if (live('sendAck')) rejectAck(Error('IPC_INVALID')); }, remaining(5_000, globalDeadline));
            child.send({ v: 1, channel: value.channel, ack: value.seq }, error => { if (!live('sendAck')) return; clearTimeout(ackTimer); if (error) rejectAck(Error('IPC_INVALID')); else resolveAck(); });
          });
        }).catch(() => { if (!live('queue')) return; event({ kind: 'failure', code: 'IPC_INVALID' }); primaryFailure ??= 'IPC_INVALID'; void stop(); });
      });
      const cutoff = Math.min(clock() + maximumMs, globalDeadline);
      timers.push(setTimeout(() => expire(cutoff === globalDeadline ? 'globalDeadline' : ipc ? 'childCutoff' : 'phaseDeadline', cutoff), Math.max(0, cutoff - clock())));
      // Bounded fallback preserves NOT_OBSERVED fields if close/quiescence never arrives.
      timers.push(setTimeout(() => { if (!live('fallback')) return; void stop().finally(() => { if (!live('fallback')) return; child.stdout.destroy(); child.stderr.destroy(); void finish(); }); }, Math.max(0, Math.min(cutoff + 2_250, globalDeadline) - clock())));
    } catch { event({ kind: 'spawnError' }); void finish(); }
  });
  return await promise;
}

function quarantine() {
  for (const name of ['evidence-manifest.json', 'results.json', 'run.stdout', 'run.stderr', 'terminal.json', 'pass-receipt.json', 'completion-receipt.json']) {
    const path = join(ATTEMPT, name); if (existsSync(path)) renameSync(path, `${path}.uncommitted`);
  }
  syncDirectory(ATTEMPT);
}

let ownerNoticeSequence = 0;
async function notifyOwner(kind, deadline) {
  if (!process.connected) throw Error('OWNER_CHANNEL_REQUIRED');
  await new Promise((resolveNotice, rejectNotice) => process.send({ v: 1, channel: 'owner', kind, seq: ++ownerNoticeSequence,
    deadlineMs: deadline - startedAt }, error => error ? rejectNotice(error) : resolveNotice()));
}

async function run() {
  if (process.argv[2] !== '--owned-coordinator' || process.env.SINK_ATTEMPT4_INTERNAL !== 'OWNING_SUPERVISOR'
    || !existsSync(join(CHECKPOINT, 'attempt-4-execution-seal.json')) || json(join(CHECKPOINT, 'attempt-4-execution-seal.json')).status !== 'SEALED'
    || existsSync(LOCK) || existsSync(ATTEMPT)) throw Error('ATTEMPT_CONSUMED_OR_ARGUMENTS_INVALID');
  const authorizationManifest = currentManifest();
  if (clock() >= startedAt + BUDGETS.preflight) throw Error('PREFLIGHT_EXPIRED');
  exclusive(LOCK, { attemptId: 'attempt-4', createdAt: new Date().toISOString(), ownerId, immutable: true, automaticRerunAllowed: false });
  mkdirSync(ATTEMPT, { mode: 0o700 }); syncDirectory(CHECKPOINT);
  const tempRoot = join(tmpdir(), `folego-worker-sink-attempt4-${randomUUID()}`);
  journalFd = openSync(join(ATTEMPT, 'progress.jsonl'), 'wx', 0o600);
  diagnosticFd = openSync(join(ATTEMPT, 'diagnostics.jsonl'), 'wx', 0o600);
  controlFd = openSync(join(ATTEMPT, 'supervisor-diagnostics.jsonl'), 'wx', 0o600);
  const onInterrupt = source => { primaryFailure ??= 'INTERRUPTED'; activeAbort?.(source); };
  const onSigint = () => onInterrupt('SIGINT'), onSigterm = () => onInterrupt('SIGTERM');
  process.once('SIGINT', onSigint); process.once('SIGTERM', onSigterm);
  let before, runtime, workloadOutcome, externalCleanup = { processGroupStopped: false, runnerTempRootRemoved: false }, drift = true;
  try {
    persistProtocol({ v: 1, channel: 'progress', seq: 1, stage: 'PREFLIGHT_HASH', transition: 'ENTER', elapsedMs: clock() - startedAt });
    before = { status: 'CANDIDATE_READY', files: authorizationManifest };
    mkdirSync(tempRoot, { mode: 0o700 });
    atomic(join(ATTEMPT, 'candidate-preflight.json'), before);
    persistProtocol({ v: 1, channel: 'progress', seq: 2, stage: 'PREFLIGHT_HASH', transition: 'COMPLETE', elapsedMs: clock() - startedAt });
    if (clock() >= startedAt + BUDGETS.preflight) throw Error('PREFLIGHT_EXPIRED');
    await notifyOwner('PREFLIGHT_COMPLETE', ownerDeadline - 3_000);
    workloadOutcome = await supervise({ entry: join(PACKAGE, 'tests/saas-worker-sink-attempt4.runtime.ts'),
      args: ['--output', ATTEMPT, '--temp-root', tempRoot, '--attempt-id', 'attempt-4'], expectedStdout: runtimeMarker, maximumMs: BUDGETS.childCutoff, ipc: true, tempRoot });
    atomic(join(ATTEMPT, 'candidate-supervisor.json'), { outcome: workloadOutcome, protocol, outcomes });
    if (workloadOutcome.status !== 'READY') throw Error('WORKLOAD_FAILED');
    runtime = json(join(ATTEMPT, 'candidate-runtime.json'));
  } catch (error) {
    primaryFailure ??= ['PREFLIGHT_FAILED', 'WORKLOAD_FAILED'].includes(error.message) ? error.message : 'CHECKPOINT_FAILED';
  } finally { await finalize(); }

  async function finalize() {
    clearTimeout(phaseTimer);
    const finalizationDeadline = Math.min(ownerDeadline, clock() + BUDGETS.externalFinalization);
    await notifyOwner('FINALIZATION_ENTER', finalizationDeadline);
    control('FINALIZATION', 'NONE');
    try {
      const outcome = await supervise({ entry: fileURLToPath(import.meta.url), args: ['--cleanup-child'], expectedStdout: marker('CLEANUP'),
        maximumMs: remaining(BUDGETS.externalFinalization - 3_000, finalizationDeadline - 3_000), tempRoot });
      cleanupOperations.push({ operation: 'REMOVE_TEMP', code: outcome.status === 'READY' ? 'NONE' : 'CLEANUP_FAILED', outcomeToken: outcome.token });
      if (outcome.status !== 'READY') cleanupFailure ??= { operation: 'REMOVE_TEMP', code: 'CLEANUP_FAILED' };
      externalCleanup = { processGroupStopped: false, outerGroupRequired: true, directChildrenStopped: outcomes.every(value => value.directChildStopped), runnerTempRootRemoved: !existsSync(tempRoot) };
      control('CLEANUP', cleanupFailure ? 'CLEANUP_FAILED' : 'NONE', 'REMOVE_TEMP');
    } catch { cleanupFailure ??= { operation: 'REMOVE_TEMP', code: 'CLEANUP_FAILED' }; }
    let pass = false;
    try {
      control('TERMINAL', !primaryFailure && !cleanupFailure ? 'NONE' : 'WORKLOAD_FAILED');
      for (const fd of [journalFd, diagnosticFd, controlFd]) { fsyncSync(fd); closeSync(fd); }
      atomic(join(ATTEMPT, 'supervision.json'), { outcomes, cleanupOperations, externalCleanup, primaryFailure, primaryStageFailure, cleanupFailure });
      if (!primaryFailure && !cleanupFailure && outcomes.every(value => value.status === 'READY')) {
        atomic(join(ATTEMPT, 'candidate-freeze-request.json'), { outcome: workloadOutcome, protocol, runtime, externalCleanup, drift: false });
        const validationOutcome = await supervise({ entry: fileURLToPath(import.meta.url), args: ['--validate-child'],
          expectedStdout: marker('VALIDATION'), maximumMs: remaining(12_000, finalizationDeadline - 8_000), tempRoot });
        atomic(join(ATTEMPT, 'candidate-finalization.json'), validationOutcome);
        if (validationOutcome.status !== 'READY') throw Error('FINALIZATION_FAILED');
        const validation = json(join(ATTEMPT, 'candidate-validation.json'));
        drift = validation.drift;
        atomic(join(ATTEMPT, 'candidate-freeze-authority.json'), { status: 'ELIGIBLE_FOR_COMMIT',
          validationSha256: sha(readFileSync(join(ATTEMPT, 'candidate-validation.json'))),
          finalizationSha256: sha(readFileSync(join(ATTEMPT, 'candidate-finalization.json'))) });
        const commitOutcome = await supervise({ entry: fileURLToPath(import.meta.url), args: ['--commit-child'],
          expectedStdout: marker('COMMIT'), maximumMs: remaining(5_000, finalizationDeadline - 3_000), tempRoot });
        atomic(join(ATTEMPT, 'commit-supervision.json'), commitOutcome);
        if (commitOutcome.status !== 'READY' || primaryFailure || cleanupFailure || clock() >= finalizationDeadline) throw Error('COMMIT_FAILED');
        const receipt = json(join(ATTEMPT, 'pass-receipt.json'));
        const manifest = json(join(ATTEMPT, 'evidence-manifest.json'));
        const candidate = { outcome: workloadOutcome, protocol, runtime, externalCleanup, drift };
        pass = committedPass({ ...candidate, receiptValid: receipt.status === 'CANDIDATE_PASS_COMMITTED'
          && Object.entries(receipt.files).every(([name, hash]) => sha(readFileSync(join(ATTEMPT, name))) === hash),
          manifestValid: Object.entries(manifest.artifacts).every(([name, hash]) => sha(readFileSync(join(ATTEMPT, name))) === hash),
          commitComplete: true, partialCommit: false });
        if (!pass) throw Error('COMMIT_FAILED');
        atomic(join(ATTEMPT, 'candidate-owner-completion.json'), { status: 'CANDIDATE_REQUIRES_OUTER_OWNER',
          passReceiptSha256: sha(readFileSync(join(ATTEMPT, 'pass-receipt.json'))),
          commitOutcomeSha256: sha(readFileSync(join(ATTEMPT, 'commit-supervision.json'))) });
      }
    } catch { primaryFailure ??= 'FINALIZATION_OR_COMMIT_FAILED'; pass = false; }
    if (!pass) {
      primaryFailure ??= 'INCOMPLETE_CHECKPOINT'; quarantine();
      const terminal = { status: 'RED', attemptId: 'attempt-4', lastStage: activeStage, seq: protocol.progress.length,
        outcome: workloadOutcome ?? null, outcomes, primaryFailure, primaryStageFailure, cleanupFailure, cleanupOperations,
        externalCleanup, drift, diagnosticFailure: protocol.failure, automaticRerunAllowed: false };
      atomic(join(ATTEMPT, 'terminal.json'), terminal);
      exclusive(join(ATTEMPT, 'run.stdout'), ''); exclusive(join(ATTEMPT, 'run.stderr'), 'SINK_ATTEMPT4_RED\n');
      atomic(join(ATTEMPT, 'red-receipt.json'), { status: 'RED_COMMITTED', terminalSha256: sha(readFileSync(join(ATTEMPT, 'terminal.json'))) });
      process.exitCode = 1;
    } else process.stdout.write('SINK_ATTEMPT4_CANDIDATE_PASS\n');
    process.removeListener('SIGINT', onSigint); process.removeListener('SIGTERM', onSigterm);
  }
}

// Independent outer owner performs only asynchronous process/pipe/IPC work.
// All filesystem inspection, hashes, fsync, quarantine and receipt writes stay
// in owned subprocesses. A shared coordinator process group owns its descendants.
let outerToken = 0, outerActive = 0, outerInterrupt;
const outerGroups = new Set();
function outerGroupRunning(pid) {
  try { process.kill(-pid, 0); return true; } catch (error) { return error.code !== 'ESRCH'; }
}
async function outerOwned(args, deadline, payload) {
  if (clock() >= deadline) return { code: null, signal: null, timedOut: false, quiescent: false,
    naturalGroupStopped: false, stdout: '', stderr: '', notStarted: true };
  const ownedToken = ++outerToken; outerActive = ownedToken;
  const guard = createCallbackGuard(ownedToken, () => outerActive);
  let child, done = false, code = null, childSignal = null, timedOut = false, interruption = null;
  let exited = false, disconnected = !(payload || args[0] === '--owned-coordinator'), outEnd = false, outClose = false, errEnd = false, errClose = false;
  let effectiveDeadline = args[0] === '--owned-coordinator' ? Math.min(deadline, startedAt + BUDGETS.preflight) : deadline;
  let finalizationDeadlineMs = null, ownerFramesSeen = 0;
  const coordinatorMode = args[0] === '--owned-coordinator';
  let stdout = '', stderr = '', outChunks = 0, errChunks = 0, outBytes = 0, errBytes = 0, overflow = false, timer;
  const kill = () => { if (child?.pid && outerGroupRunning(child.pid)) { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Not confirmed until observed. */ } } };
  return await new Promise(resolveOwned => {
    const finish = () => {
      if (done || !guard.accept('finish')) return; done = true; clearTimeout(timer);
      const naturalGroupStopped = child?.pid ? !outerGroupRunning(child.pid) : false;
      if (!naturalGroupStopped) kill();
      const quiescent = exited && disconnected && outEnd && outClose && errEnd && errClose && naturalGroupStopped && !overflow;
      guard.seal(); outerActive = 0; outerInterrupt = undefined;
      resolveOwned({ code, signal: childSignal, timedOut, interruption, quiescent, naturalGroupStopped,
        stdout, stderr, finalizationDeadlineMs, deadlineSource: timedOut ? (finalizationDeadlineMs !== null ? 'OWNER_FINALIZATION_DEADLINE' : ownerFramesSeen === 0 && coordinatorMode ? 'OWNER_PREFLIGHT_DEADLINE' : 'OWNER_GLOBAL_RESERVE_DEADLINE') : 'NONE' });
    };
    const terminate = (source, deadlineObserved) => {
      if (!guard.accept(deadlineObserved ? 'deadline' : 'termination')) return;
      if (deadlineObserved) timedOut = true; else interruption = source;
      kill(); child?.stdout.destroy(); child?.stderr.destroy();
      if (child?.connected) { try { child.disconnect(); } catch { /* RED remains non-quiescent. */ } }
      finish();
    };
    outerInterrupt = source => terminate(source, false);
    try {
      child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args], { cwd: PACKAGE, detached: true,
        env: sanitizedEnv({ SINK_ATTEMPT4_INTERNAL: 'OWNING_SUPERVISOR', SINK_ATTEMPT4_OWNER_STARTED_AT: String(startedAt),
          SINK_ATTEMPT4_OWNER_MONO: startedMono.toString(), SINK_ATTEMPT4_OWNER_ID: ownerId }), stdio: payload || coordinatorMode ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'] });
      if (child.pid) outerGroups.add(child.pid);
      for (const channel of ['stdout', 'stderr']) {
        const stream = child[channel];
        stream.on('data', bytes => {
          if (!guard.accept('data')) return;
          if (channel === 'stdout') { outBytes += bytes.byteLength; stdout += bytes.subarray(0, Math.max(0, CAPS.outputBytes + 1 - Buffer.byteLength(stdout))).toString('utf8'); outChunks++; }
          else { errBytes += bytes.byteLength; stderr += bytes.subarray(0, Math.max(0, CAPS.outputBytes + 1 - Buffer.byteLength(stderr))).toString('utf8'); errChunks++; }
          if (outBytes > CAPS.outputBytes || errBytes > CAPS.outputBytes
            || outChunks > CAPS.outputChunks || errChunks > CAPS.outputChunks) { overflow = true; terminate('OUTPUT_OVERFLOW', false); }
        });
        stream.once('error', () => { if (guard.accept('streamError')) terminate('STREAM_ERROR', false); });
        stream.once('end', () => { if (!guard.accept('end')) return; if (channel === 'stdout') outEnd = true; else errEnd = true; });
        stream.once('close', () => { if (!guard.accept('streamClose')) return; if (channel === 'stdout') outClose = true; else errClose = true; });
      }
      child.once('error', () => { if (guard.accept('error')) finish(); });
      child.once('exit', (value, signal) => { if (!guard.accept('exit')) return; code = value; childSignal = signal; exited = true; });
      child.once('disconnect', () => { if (guard.accept('disconnect')) disconnected = true; });
      child.once('close', () => { if (guard.accept('close')) finish(); });
      if (coordinatorMode) child.on('message', value => {
        if (!guard.accept('message')) return;
        ownerFramesSeen++;
        if (ownerFramesSeen > 2 || value?.seq !== ownerFramesSeen || messageBytes(value) > CAPS.eventBytes
          || Object.keys(value ?? {}).sort().join(',') !== 'channel,deadlineMs,kind,seq,v'
          || value.v !== 1 || value.channel !== 'owner'
          || finalizationDeadlineMs !== null
          || !['PREFLIGHT_COMPLETE', 'FINALIZATION_ENTER'].includes(value.kind)
          || (ownerFramesSeen === 2 && value.kind !== 'FINALIZATION_ENTER')
          || (value.kind === 'PREFLIGHT_COMPLETE' && (clock() >= startedAt + BUDGETS.preflight || value.deadlineMs !== BUDGETS.global - 3_000))
          || (value.kind === 'FINALIZATION_ENTER' && value.deadlineMs > clock() - startedAt + BUDGETS.externalFinalization)
          || !Number.isSafeInteger(value.deadlineMs) || value.deadlineMs > BUDGETS.global || value.deadlineMs <= 0) { terminate('IPC_ERROR', false); return; }
        if (value.kind === 'FINALIZATION_ENTER') finalizationDeadlineMs = value.deadlineMs;
        effectiveDeadline = value.kind === 'PREFLIGHT_COMPLETE' ? Math.min(deadline, startedAt + value.deadlineMs)
          : Math.min(deadline, startedAt + value.deadlineMs - 3_000);
        clearTimeout(timer);
        if (clock() >= effectiveDeadline) terminate('OWNER_DEADLINE', true);
        else timer = setTimeout(() => terminate('OWNER_DEADLINE', true), effectiveDeadline - clock());
      });
      if (payload) {
        if (messageBytes(payload) > CAPS.eventBytes) { terminate('CONTROL_OVERFLOW', false); return; }
        child.send(payload, error => { if (guard.accept('sendAck') && error) terminate('IPC_ERROR', false); });
      }
      const wait = effectiveDeadline - clock();
      if (wait <= 0) terminate('OWNER_DEADLINE', true);
      else timer = setTimeout(() => terminate('OWNER_DEADLINE', true), wait);
    } catch { finish(); }
  });
}

async function owner() {
  if (process.argv.length !== 2) { process.exitCode = 1; return; }
  let interrupted = false, interruptionSource = 'NONE';
  const sigint = () => { interrupted = true; interruptionSource = 'SIGINT'; outerInterrupt?.('SIGINT'); };
  const sigterm = () => { interrupted = true; interruptionSource = 'SIGTERM'; outerInterrupt?.('SIGTERM'); };
  process.once('SIGINT', sigint); process.once('SIGTERM', sigterm);
  try {
    const coordinator = await outerOwned(['--owned-coordinator'], ownerDeadline - 3_000);
    const candidate = !interrupted && coordinator.code === 0 && coordinator.signal === null
      && !coordinator.timedOut && coordinator.quiescent && coordinator.naturalGroupStopped
      && coordinator.stdout === 'SINK_ATTEMPT4_CANDIDATE_PASS\n' && coordinator.stderr === '';
    // This bounded control witness is not a file write or a parent-side hash.
    const completionDeadline = Math.min(ownerDeadline, coordinator.finalizationDeadlineMs === null || coordinator.finalizationDeadlineMs === undefined
      ? clock() + BUDGETS.externalFinalization : startedAt + coordinator.finalizationDeadlineMs);
    const witness = { v: 1, ownerId, status: candidate ? 'PASS_CANDIDATE' : 'RED', coordinatorExit: coordinator.code,
      coordinatorSignal: coordinator.signal, coordinatorTimedOut: coordinator.timedOut,
      coordinatorQuiescent: coordinator.quiescent, coordinatorNaturalGroupStopped: coordinator.naturalGroupStopped,
      interrupted, interruptionSource, terminationSource: coordinator.interruption ?? 'NONE', deadlineSource: coordinator.deadlineSource ?? 'NONE', requestedAction: interrupted || coordinator.timedOut || coordinator.interruption ? 'KILL_OWNED_GROUP' : 'NONE', ownerElapsedMs: clock() - startedAt, ownerDeadlineMs: completionDeadline - startedAt, globalMaximumMs: BUDGETS.global };
    const completion = await outerOwned(['--owner-completion-child'], completionDeadline, witness);
    const pass = ownerPassEligible({ candidate, completion, interrupted, elapsedMs: clock() - startedAt, deadlineMs: completionDeadline - startedAt,
      requiredMarker: marker('OWNER_COMPLETION') });
    if (pass) process.stdout.write('SINK_ATTEMPT4_PASS\n');
    else { process.stderr.write('SINK_ATTEMPT4_OWNER_RED\n'); process.exitCode = 1; }
  } finally {
    for (const pid of outerGroups) if (outerGroupRunning(pid)) { try { process.kill(-pid, 'SIGKILL'); } catch { /* Exit remains non-PASS. */ } }
    process.removeListener('SIGINT', sigint); process.removeListener('SIGTERM', sigterm);
  }
}

function ownerCompletion(witness) {
  const keys = ['v', 'ownerId', 'status', 'coordinatorExit', 'coordinatorSignal', 'coordinatorTimedOut', 'coordinatorQuiescent',
    'coordinatorNaturalGroupStopped', 'interrupted', 'interruptionSource', 'terminationSource', 'deadlineSource', 'requestedAction', 'ownerElapsedMs', 'ownerDeadlineMs', 'globalMaximumMs'];
  if (!witness || Object.keys(witness).sort().join(',') !== keys.sort().join(',') || messageBytes(witness) > CAPS.eventBytes
    || witness.v !== 1 || !['PASS_CANDIDATE', 'RED'].includes(witness.status) || witness.globalMaximumMs !== BUDGETS.global
    || !Number.isSafeInteger(witness.ownerDeadlineMs) || witness.ownerDeadlineMs <= 0 || witness.ownerDeadlineMs > BUDGETS.global) throw Error('OWNER_WITNESS_INVALID');
  if (clock() >= Math.min(ownerDeadline, startedAt + witness.ownerDeadlineMs)) throw Error('OWNER_DEADLINE');
  if (!existsSync(LOCK) || json(LOCK).ownerId !== witness.ownerId || witness.ownerId !== ownerId) throw Error('OWNER_LOCK_MISMATCH');
  const eligible = witness.status === 'PASS_CANDIDATE' && witness.coordinatorExit === 0 && witness.coordinatorSignal === null
    && witness.coordinatorTimedOut === false && witness.coordinatorQuiescent === true
    && witness.coordinatorNaturalGroupStopped === true && witness.interrupted === false;
  if (eligible) {
    const candidateCompletion = json(join(ATTEMPT, 'candidate-owner-completion.json'));
    const commitOutcome = json(join(ATTEMPT, 'commit-supervision.json'));
    const receipt = json(join(ATTEMPT, 'pass-receipt.json')), manifest = json(join(ATTEMPT, 'evidence-manifest.json'));
    if (Object.keys(receipt.files ?? {}).sort().join(',') !== [...committedNames].sort().join(',')
      || Object.keys(manifest.artifacts ?? {}).sort().join(',') !== [...evidenceNames].sort().join(',')
      || candidateCompletion.status !== 'CANDIDATE_REQUIRES_OUTER_OWNER' || commitOutcome.status !== 'READY'
      || candidateCompletion.passReceiptSha256 !== sha(readFileSync(join(ATTEMPT, 'pass-receipt.json')))
      || candidateCompletion.commitOutcomeSha256 !== sha(readFileSync(join(ATTEMPT, 'commit-supervision.json')))
      || receipt.status !== 'CANDIDATE_PASS_COMMITTED'
      || !Object.entries(receipt.files).every(([name, hash]) => sha(readFileSync(join(ATTEMPT, name))) === hash)
      || !Object.entries(manifest.artifacts).every(([name, hash]) => sha(readFileSync(join(ATTEMPT, name))) === hash)
      || JSON.stringify(manifest.sourceManifest) !== JSON.stringify(currentManifest())) throw Error('OWNER_FINAL_VERIFY_FAILED');
    if (clock() >= Math.min(ownerDeadline, startedAt + witness.ownerDeadlineMs)) throw Error('OWNER_DEADLINE');
    atomic(join(ATTEMPT, 'completion-receipt.json'), { status: 'PASS_MATERIALIZED_REQUIRES_OWNER_EXIT_ZERO',
      passReceiptSha256: sha(readFileSync(join(ATTEMPT, 'pass-receipt.json'))), ownerWitness: witness,
      ownerExitZeroRequired: true, ownerStdoutRequired: 'SINK_ATTEMPT4_PASS\n', automaticRerunAllowed: false });
  } else if (existsSync(ATTEMPT)) {
    const terminalPath = join(ATTEMPT, 'terminal.json');
    if (existsSync(terminalPath) && json(terminalPath).status === 'RED') {
      atomic(join(ATTEMPT, 'owner-failure.json'), { status: 'RED', ownerWitness: witness, automaticRerunAllowed: false });
    } else {
      quarantine();
      atomic(terminalPath, { status: 'RED', attemptId: 'attempt-4', code: 'OUTER_OWNER_FAILED', ownerWitness: witness, automaticRerunAllowed: false });
      exclusive(join(ATTEMPT, 'run.stdout'), ''); exclusive(join(ATTEMPT, 'run.stderr'), 'SINK_ATTEMPT4_RED\n');
    }
    atomic(join(ATTEMPT, 'owner-red-receipt.json'), { status: 'RED_COMMITTED', terminalSha256: sha(readFileSync(terminalPath)) });
  }
  process.stdout.write(marker('OWNER_COMPLETION'));
}

if (process.argv[2] === '--owned-coordinator') {
  await run().catch(() => { process.stderr.write('SINK_ATTEMPT4_RUNNER_RED\n'); process.exitCode = 1; }).finally(() => { if (process.connected) process.disconnect(); });
} else if (process.argv[2] === '--owner-completion-child') {
  if (process.env.SINK_ATTEMPT4_INTERNAL !== 'OWNING_SUPERVISOR') throw Error('OWNING_RUNNER_REQUIRED');
  function onOwnerWitness(value) {
    process.removeListener('message', onOwnerWitness);
    try { ownerCompletion(value); } catch { process.stderr.write('SINK_ATTEMPT4_OWNER_COMPLETION_RED\n'); process.exitCode = 1; }
    finally { if (process.connected) process.disconnect(); }
  }
  process.on('message', onOwnerWitness);
} else if (process.argv[2]) {
  if (process.env.SINK_ATTEMPT4_INTERNAL !== 'OWNING_SUPERVISOR') throw Error('OWNING_RUNNER_REQUIRED');
  const tempRoot = process.env.SINK_ATTEMPT4_TEMP_ROOT;
  if (!tempRoot || resolve(tempRoot) !== tempRoot || !tempRoot.startsWith(`${tmpdir()}/folego-worker-sink-attempt4-`)) throw Error('TEMP_ROOT_INVALID');
  try {
    if (process.argv[2] === '--validate-child') {
      const candidate = json(join(ATTEMPT, 'candidate-freeze-request.json'));
      const before = json(join(ATTEMPT, 'candidate-preflight.json'));
      const after = currentManifest();
      if (JSON.stringify(before.files) !== JSON.stringify(after) || !candidateEligible(candidate)) throw Error('FINALIZATION_INVALID');
      const progress = readFileSync(join(ATTEMPT, 'progress.jsonl'), 'utf8');
      const diagnostics = readFileSync(join(ATTEMPT, 'diagnostics.jsonl'), 'utf8');
      if (progress !== candidate.protocol.progress.map(value => `${JSON.stringify(value)}\n`).join('')
        || diagnostics !== candidate.protocol.diagnostics.map(value => `${JSON.stringify(value)}\n`).join('')) throw Error('JOURNAL_DRIFT');
      if (JSON.stringify(candidate.runtime) !== JSON.stringify(json(join(ATTEMPT, 'candidate-runtime.json')))) throw Error('RESULT_DRIFT');
      atomic(join(ATTEMPT, 'candidate-validation.json'), { status: 'CANDIDATE_READY', drift: false, sourceManifest: after });
      process.stdout.write(marker('VALIDATION'));
    } else if (process.argv[2] === '--commit-child') {
      const authority = json(join(ATTEMPT, 'candidate-freeze-authority.json'));
      if (authority.status !== 'ELIGIBLE_FOR_COMMIT'
        || authority.validationSha256 !== sha(readFileSync(join(ATTEMPT, 'candidate-validation.json')))
        || authority.finalizationSha256 !== sha(readFileSync(join(ATTEMPT, 'candidate-finalization.json')))
        || json(join(ATTEMPT, 'candidate-finalization.json')).status !== 'READY') throw Error('FREEZE_INVALID');
      const candidate = json(join(ATTEMPT, 'candidate-freeze-request.json'));
      const validation = json(join(ATTEMPT, 'candidate-validation.json'));
      if (!candidateEligible(candidate) || JSON.stringify(validation.sourceManifest) !== JSON.stringify(currentManifest())) throw Error('COMMIT_DRIFT');
      atomic(join(ATTEMPT, 'evidence-manifest.json'), { status: 'CANDIDATE_PASS', attemptId: 'attempt-4', drift: false,
        sourceManifest: validation.sourceManifest, artifacts: Object.fromEntries(evidenceNames.map(name => [name, sha(readFileSync(join(ATTEMPT, name)))])) });
      atomic(join(ATTEMPT, 'results.json'), { status: 'CANDIDATE_PASS', attemptId: 'attempt-4', oracles: 9, localSyntheticOnly: true, automaticRerunAllowed: false });
      exclusive(join(ATTEMPT, 'run.stdout'), `${JSON.stringify({ status: 'CANDIDATE_PASS', oracles: 9, localSyntheticOnly: true })}\n`);
      exclusive(join(ATTEMPT, 'run.stderr'), '');
      atomic(join(ATTEMPT, 'terminal.json'), { status: 'CANDIDATE_PASS', attemptId: 'attempt-4', outcome: candidate.outcome,
        cleanup: candidate.externalCleanup, completionReceiptRequired: true, automaticRerunAllowed: false });
      atomic(join(ATTEMPT, 'pass-receipt.json'), { status: 'CANDIDATE_PASS_COMMITTED', attemptId: 'attempt-4',
        files: Object.fromEntries(committedNames.map(name => [name, sha(readFileSync(join(ATTEMPT, name)))])) });
      process.stdout.write(marker('COMMIT'));
    } else if (process.argv[2] === '--cleanup-child') {
      rmSync(tempRoot, { recursive: true, force: true });
      if (existsSync(tempRoot)) throw Error('TEMP_REMOVE_FAILED');
      process.stdout.write(marker('CLEANUP'));
    } else throw Error('MODE_INVALID');
  } catch { process.stderr.write('SINK_ATTEMPT4_CHILD_RED\n'); process.exitCode = 1; }
} else {
  await owner().catch(() => { process.stderr.write('SINK_ATTEMPT4_OWNER_RED\n'); process.exitCode = 1; });
}
