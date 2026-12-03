import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { hostname, tmpdir, userInfo } from 'node:os';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { fstatSync, readSync, writeSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// These literals are filled only from the reviewed G0 freeze in a new source
// revision. In particular, no argv/env value may choose a browser or session.
const FREEZE = Object.freeze({
  headless: null, webkitExecutablePath: null, webkitBundlePath: null, webkitBundleSha256: null,
  host: null, userId: null, osSessionId: null, osSessionMethod: null,
  displayId: null, displayMethod: null, outputPath: null,
});
const PACKAGE = fileURLToPath(new URL('../../', import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const PLAN = join(PACKAGE, 'qa/SAAS-01-AC10-H5-WEBKIT-RECOVERY-PLAN-R2-2026-12-02.md');
const OUTPUT_PARENT = join(PACKAGE, 'qa/saas-01-hosted-h5-checkpoint');
const SAMPLE_MS = 60_000;
const CLEANUP_MS = 30_000;
const SAMPLE_ACK_GRACE_MS = 1_000;
const ORIGINAL_HTML = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>G1 original</title></head><body>G1 original</body></html>';
const AUXILIARY_HTML = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>G1 auxiliary</title></head><body>G1 auxiliary</body></html>';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const hex64 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const inside = (root, path) => path === root || path.startsWith(root + sep);
const FAILURE_CODES = new Set([
  'G1_PROCESS_EGRESS_GUARD_NOT_IMPLEMENTED', 'G1_SESSION_METHOD_UNFROZEN',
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
]);
const failureCode = (error, fallback) => error instanceof Error && FAILURE_CODES.has(error.message)
  ? error.message : FAILURE_CODES.has(fallback) ? fallback : 'G1_UNKNOWN_FAILURE';

async function recordPreconditionRejection(error, startedAt) {
  await mkdir(OUTPUT_PARENT, { recursive: true });
  const parentInfo = await lstat(OUTPUT_PARENT);
  if (!parentInfo.isDirectory() || await realpath(OUTPUT_PARENT) !== OUTPUT_PARENT) throw new Error('G1_REJECTION_PARENT_INVALID');
  const output = join(OUTPUT_PARENT, `r2-g1-rejected-${Date.now()}-${randomBytes(8).toString('hex')}`);
  await mkdir(output, { mode: 0o700 });
  const evidence = { kind: 'H5_R2_G1_PRECONDITION_REJECTION', state: 'NO_GO_PRECONDITION',
    firstFailure: { code: failureCode(error, 'G1_PRECONDITION_FAILED') },
    command: { executable: process.execPath, argv: [SELF, '--probe'], cwd: PACKAGE },
    startedAt, finishedAt: new Date().toISOString(), exitCode: 1, browserStarted: false,
    retries: 0, traceExported: false, probeSha256: hash(await readFile(SELF)), planSha256: hash(await readFile(PLAN)) };
  await writeFile(join(output, 'rejection.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
}

async function recordWorkerPreconditionFailure(output, error, sampleDeadline) {
  if (output !== FREEZE.outputPath) return;
  const info = await lstat(output);
  if (!info.isDirectory() || (info.mode & 0o777) !== 0o700
    || info.uid !== process.getuid() || await realpath(output) !== output) return;
  const evidence = { kind: 'H5_R2_G1_FOCUS_PROBE', state: 'HARNESS_OR_INFRA_FAIL',
    firstFailure: { code: failureCode(error, 'G1_WORKER_PRECONDITION_FAILED') },
    sampleDeadline, browserStarted: false, traceExported: false, cleanup: null };
  await writeFile(join(output, 'probe.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
}

function requireProcessEgressGuard() {
  // A Playwright page route cannot constrain WebKit's own processes. G1 stays
  // NO-GO until a reviewed loopback-only guard covers the full process tree.
  throw new Error('G1_PROCESS_EGRESS_GUARD_NOT_IMPLEMENTED');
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
    if (!stat.isFIFO() && !stat.isSocket()) throw new Error('fd');
    const buffer = Buffer.alloc(512);
    let data = '';
    while (data.length <= 512) {
      const count = readSync(3, buffer, 0, buffer.length, null);
      if (!count) break;
      data += buffer.toString('utf8', 0, count);
    }
    if (data.length > 512 || !data.endsWith('\n')) throw new Error('receipt');
    const value = JSON.parse(data);
    if (Object.keys(value).sort().join(',') !== 'nonce,output,parentPid,protocol,sampleDeadline'
      || value.protocol !== 'folego-h5-r2-g1-parent-v1'
      || value.parentPid !== process.ppid || value.output !== output || !hex64(value.nonce)
      || !Number.isSafeInteger(value.sampleDeadline) || value.sampleDeadline <= Date.now()
      || value.sampleDeadline > Date.now() + SAMPLE_MS) throw new Error('receipt');
    return value.sampleDeadline;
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
  requireProcessEgressGuard();
  const sampleDeadline = readParentReceipt(output);
  let identityBefore, bundleBefore, webkit;
  try {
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
  const evidence = { kind: 'H5_R2_G1_FOCUS_PROBE', state: 'HARNESS_OR_INFRA_FAIL', mode: FREEZE.headless ? 'headless' : 'headed',
    identityBefore, bundleSha256: bundleBefore, port: null, bind: '127.0.0.1', baseline: null, underAuxiliary: null,
    returned: null, events: [], externalAttempts: 0, traceExported: false, sampleDeadline, cleanup, firstFailure: null };
  const firstFailure = code => { evidence.firstFailure ??= { code }; };
  let phase = 'TEMP';
  const phaseFailures = Object.freeze({ TEMP: 'G1_TEMP_SETUP_FAILED', BIND: 'G1_BIND_FAILED',
    BROWSER_LAUNCH: 'G1_BROWSER_LAUNCH_FAILED', ROUTE: 'G1_ROUTE_FAILED',
    NAVIGATION: 'G1_NAVIGATION_FAILED', FOCUS_SAMPLE: 'G1_FOCUS_SAMPLE_FAILED' });
  let interrupted = false;
  const onTerm = () => { interrupted = true; };
  process.once('SIGTERM', onTerm);
  try {
    tempDir = await mkdtemp(join(tmpdir(), 'folego-h5-r2-g1-'));
    phase = 'BIND';
    await new Promise((yes, no) => { server.once('error', no); server.listen(0, '127.0.0.1', () => { server.off('error', no); yes(); }); });
    const address = server.address();
    assert.ok(address && typeof address !== 'string' && address.address === '127.0.0.1');
    port = address.port; evidence.port = port;
    const origin = `http://127.0.0.1:${port}`;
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
    if (interrupted) firstFailure('G1_SUPERVISOR_INTERRUPTED');
    if (evidence.externalAttempts !== 0) firstFailure('G1_EXTERNAL_ATTEMPT');
    if (!Object.values(cleanup).every(Boolean)) firstFailure('G1_CLEANUP_INCOMPLETE');
    if (evidence.firstFailure) evidence.state = 'HARNESS_OR_INFRA_FAIL';
    await writeFile(join(output, 'probe.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o600 });
  }
  process.exitCode = evidence.state === 'FOCUS_NATIVE_CONFIRMED' ? 0 : 1;
}

async function supervisor() {
  const startedAt = new Date().toISOString();
  try {
    requireProcessEgressGuard();
    requireFreeze();
    await verifyBundle();
  } catch (error) {
    await recordPreconditionRejection(error, startedAt);
    process.exitCode = 1;
    return;
  }
  const output = FREEZE.outputPath;
  await mkdir(OUTPUT_PARENT, { recursive: true });
  await mkdir(output, { mode: 0o700 });
  const spawnedAt = Date.now(), sampleDeadline = spawnedAt + SAMPLE_MS, overallDeadline = sampleDeadline + CLEANUP_MS;
  const child = spawn(process.execPath, [SELF, '--child', output], {
    cwd: PACKAGE, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
    env: Object.fromEntries(['PATH', 'TMPDIR', 'LANG', FREEZE.osSessionMethod.slice(4), FREEZE.displayMethod.slice(4)]
      .filter(Boolean).map(key => [key, process.env[key] ?? ''])),
  });
  child.stdio[3].end(JSON.stringify({ protocol: 'folego-h5-r2-g1-parent-v1', nonce: randomBytes(32).toString('hex'), parentPid: process.pid, output, sampleDeadline }) + '\n');
  let sampleAck = '';
  child.stdio[4].on('data', chunk => { sampleAck += chunk.toString('utf8'); if (sampleAck.length > 32) sampleAck = 'INVALID'; });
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
  const sampleWatchdog = setTimeout(() => {
    if (sampleAck !== 'SAMPLE_ENDED\n') { timedOut = true; stop('SIGTERM'); }
  }, Math.max(0, sampleDeadline + SAMPLE_ACK_GRACE_MS - Date.now()));
  const cleanupWatchdog = setTimeout(() => { timedOut = true; stop('SIGKILL'); }, Math.max(0, overallDeadline - Date.now()));
  const exit = await new Promise(resolveExit => { child.once('error', () => resolveExit({ code: null, signal: 'SPAWN_ERROR' })); child.once('exit', (code, signal) => resolveExit({ code, signal })); });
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
  clearTimeout(cleanupWatchdog);
  const afterCleanup = state();
  const processTreeGone = afterCleanup.processTreeGone;
  const descendantsGone = afterCleanup.survivingDescendants.length === 0;
  let firstFailure = null;
  try {
    const workerEvidence = JSON.parse(await readFile(join(output, 'probe.json'), 'utf8'));
    const code = workerEvidence.firstFailure?.code;
    if (FAILURE_CODES.has(code)) firstFailure = { code };
    else if (exit.code !== 0 && workerEvidence.state !== 'ENV_FOCUS_UNAVAILABLE') firstFailure = { code: 'G1_WORKER_FAILURE_UNCLASSIFIED' };
  } catch { firstFailure = { code: 'G1_WORKER_EVIDENCE_MISSING' }; }
  const receipt = { kind: 'H5_R2_G1_SUPERVISOR', rootPid: process.pid, childPid: child.pid, exit, timedOut,
    startedAt, finishedAt: new Date().toISOString(), command: { executable: process.execPath, argv: [SELF, '--child', output], cwd: PACKAGE },
    descendantPids: [...seenDescendants].sort((a, b) => a - b), descendantsGone, inventoryFailed,
    afterChildExit, afterCleanup, survivorsObserved, signals, sampleEndAcknowledged: sampleAck === 'SAMPLE_ENDED\n', firstFailure,
    processTreeGone, sampleDeadline, overallDeadline, maxSampleMs: SAMPLE_MS, sampleAckGraceMs: SAMPLE_ACK_GRACE_MS,
    maxCleanupMs: CLEANUP_MS, retries: 0, traceExported: false,
    planSha256: hash(await readFile(PLAN)), probeSha256: hash(await readFile(SELF)) };
  await writeFile(join(output, 'supervisor.json'), JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 });
  if (exit.code !== 0 || timedOut || sampleAck !== 'SAMPLE_ENDED\n'
    || survivorsObserved || !processTreeGone || !descendantsGone || inventoryFailed) process.exitCode = 1;
}

const args = process.argv.slice(2);
if (resolve(process.argv[1] ?? '') === SELF) {
  if (args.length === 1 && args[0] === '--probe') supervisor().catch(() => { process.stderr.write('G1_PROBE_BLOCKED_OR_FAILED\n'); process.exitCode = 1; });
  else if (args.length === 2 && args[0] === '--child' && isAbsolute(args[1])) worker(args[1]).catch(() => { process.stderr.write('G1_WORKER_FAILED\n'); process.exitCode = 1; });
  else { process.stderr.write('G1_ARGUMENT_INVALID\n'); process.exitCode = 2; }
}
