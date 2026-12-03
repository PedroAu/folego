import { buildOptions } from '../../qa/saas-01-worker-sink-checkpoint/attempt5-options.mjs';
import { validateInventory, projectConvertedManifest } from '../../qa/saas-01-worker-sink-checkpoint/attempt5-manifest-contract.mjs';
import { ENTRY_SOURCE } from '../../qa/saas-01-worker-sink-checkpoint/attempt5-entry-source.mjs';
import { PRIVATE_ROUTE } from '../../qa/saas-01-worker-sink-checkpoint/attempt5-private-request.mjs';
import { createBootState, bootTransition, classifyBootFailure } from '../../qa/saas-01-worker-sink-checkpoint/attempt5-bootstrap-contract.mjs';
import { createResourceCleanup, resourceCleanupEvent, cleanupSummary, rpcDeadline } from '../../qa/saas-01-worker-sink-checkpoint/attempt5-supervisor.mjs';

export const optionsBuilder = buildOptions;
// Importing this file never acquires filesystem, process, network or runtime resources.
export async function prepareManifestInput(tempRoot) {
  const fs = await import('node:fs/promises');
  const { join, resolve, relative } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { createHash } = await import('node:crypto');
  if (typeof tempRoot !== 'string' || resolve(tempRoot) !== tempRoot || tempRoot === '/' || await fs.realpath(tempRoot) !== tempRoot
    || (await fs.lstat(tempRoot)).isSymbolicLink()) throw Error('SINK_TEMP_ROOT_INVALID');
  const runDirectory = join(tempRoot, 'worker-runtime'), serverDirectory = join(runDirectory, 'server'), clientDirectory = join(runDirectory, 'client');
  const scan = async (root, directory = root, names = [], owned = false) => {
    if ((await fs.lstat(directory)).isSymbolicLink() || await fs.realpath(directory) !== directory) throw Error('SINK_SYMLINK_FORBIDDEN');
    if (owned) await fs.chmod(directory, 0o700);
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink() || await fs.realpath(path) !== path) throw Error('SINK_SYMLINK_FORBIDDEN');
      if (entry.isDirectory()) await scan(root, path, names, owned);
      else if (entry.isFile()) { if (owned) await fs.chmod(path, 0o600); names.push(relative(root, path)); }
      else throw Error('SINK_ARTIFACT_ENTRY_INVALID');
    }
    return names;
  };
  const server = fileURLToPath(new URL('../../dist/server/', import.meta.url)).replace(/\/$/, '');
  const client = fileURLToPath(new URL('../../dist/client/', import.meta.url)).replace(/\/$/, '');
  await scan(server); await scan(client); await fs.mkdir(runDirectory, { mode: 0o700 });
  await fs.cp(server, serverDirectory, { recursive: true, dereference: false });
  await fs.cp(client, clientDirectory, { recursive: true, dereference: false });
  const configText = await fs.readFile(join(serverDirectory, 'wrangler.json'), 'utf8');
  const config = JSON.parse(configText);
  if (config.main !== 'index.js') throw Error('SINK_COMPILED_ENTRY_MISSING');
  const moduleNames = (await scan(serverDirectory, serverDirectory, [], true)).filter(name => /\.(?:mjs|js)$/.test(name))
    .sort((a, b) => a === 'index.js' ? -1 : b === 'index.js' ? 1 : a.localeCompare(b));
  const assetNames = (await scan(clientDirectory, clientDirectory, [], true)).sort();
  const callback = () => { throw Error('SINK_CONVERTER_CALLED_CALLBACK'); };
  const input = { tempRoot, runDirectory, serverDirectory, clientDirectory, compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags, moduleNames,
    privateRequestSource: await fs.readFile(new URL('../../qa/saas-01-worker-sink-checkpoint/attempt5-private-request.mjs', import.meta.url), 'utf8'),
    token: '0'.repeat(64), handleStructuredLogs: callback, denyEgress: callback, storageEnabled: true, admissionLimit: 100 };
  const io = { realpath: fs.realpath, lstat: async path => { const info = await fs.lstat(path); return { symlink: info.isSymbolicLink(), directory: info.isDirectory() }; },
    readText: path => fs.readFile(path, 'utf8'), sha256: text => createHash('sha256').update(text).digest('hex') };
  const inventory = await validateOwnedInventory(input, io);
  const provenance = io.sha256(JSON.stringify({ config: io.sha256(configText), helper: io.sha256(input.privateRequestSource),
    lock: io.sha256(await fs.readFile(new URL('../../package-lock.json', import.meta.url), 'utf8')),
    assets: await Promise.all(assetNames.map(async name => ({ name, sha256: io.sha256(await fs.readFile(join(clientDirectory, name))) }))) }));
  return { input, inventory, provenance, verifyOwnedPaths: async () => {
    await scan(clientDirectory); return JSON.stringify(await validateOwnedInventory(input, io)) === JSON.stringify(inventory);
  } };
}

export async function validateOwnedInventory(input, io) {
  const invalid = () => { throw Error('SINK_OWNED_INVENTORY_INVALID'); };
  try { buildOptions(input); } catch { invalid(); }
  for (const path of [input.tempRoot, input.runDirectory, input.serverDirectory, input.clientDirectory]) {
    const info = await io.lstat(path);
    if (info.symlink || !info.directory || await io.realpath(path) !== path) invalid();
  }
  const rows = [];
  for (const name of input.moduleNames) {
    const parts = name.split('/');
    for (let index = 1; index <= parts.length; index++) {
      const path = input.serverDirectory + '/' + parts.slice(0, index).join('/');
      const info = await io.lstat(path);
      if (info.symlink || info.directory !== (index < parts.length) || await io.realpath(path) !== path) invalid();
    }
    const path = input.serverDirectory + '/' + name, contents = await io.readText(path);
    rows.push({ name, realpath: path, symlink: false, contents, bytes: new TextEncoder().encode(contents).byteLength, sha256: io.sha256(contents) });
  }
  if (!validateInventory(input, rows)) invalid();
  return rows;
}

export async function bootWithAdapters(ports) {
  let state = createBootState(), primaryError, worker, database, failureDurable = false;
  const operations = [['BOOT_READY', 'ready'], ['BOOT_GET_WORKER', 'getWorker'], ['BOOT_GET_D1', 'getD1']];
  for (let index = 0; index < operations.length; index++) {
    const [suboperation, method] = operations[index];
    state = bootTransition(state, { kind: 'ENTER', suboperation });
    try {
      const value = await ports[method]();
      if (index === 1) worker = value;
      if (index === 2) database = value;
      state = bootTransition(state, { kind: 'RETURN', suboperation });
    } catch (error) {
      primaryError = error;
      ports.onPrimaryError?.(error);
      state = bootTransition(state, { kind: 'FAIL', suboperation, classification: classifyBootFailure(error) });
      try { failureDurable = await ports.publishFailure(state) === true; } catch { /* Retain the original local error; no false ACK. */ }
      try { await ports.cleanup(); } catch { /* Cleanup failure cannot replace boot failure. */ }
      break;
    }
  }
  return { state, primaryError, worker, database, failureDurable };
}

export function createCleanupAdapter(ports, acquired, callbacks = {}) {
  let state = createResourceCleanup(1, acquired), closing, sealed = false, published, snapshot;
  const publish = reason => {
    if (!published) {
      if (reason && state.failure === null) state.failure = reason;
      snapshot = cleanupSummary(state); sealed = true;
      published = Promise.resolve().then(() => callbacks.onSnapshot?.(structuredClone(snapshot))).then(() => snapshot);
    }
    return published;
  };
  const close = () => {
    if (!closing) closing = (async () => {
      for (const [operation, resource, method] of [['DISPOSE', 'runtime', 'dispose'], ['REMOVE_TEMP', 'directory', 'remove']]) {
        if (sealed) break;
        if (!state.acquired[resource]) continue;
        state = resourceCleanupEvent(state, { token: 1, operation, kind: 'ATTEMPT' });
        try {
          await ports[method]();
          if (sealed) break;
          if (operation === 'REMOVE_TEMP') {
            const absent = await ports.absent();
            state = resourceCleanupEvent(state, { token: 1, operation, kind: 'SUCCEEDED', absent });
          } else state = resourceCleanupEvent(state, { token: 1, operation, kind: 'SUCCEEDED' });
        } catch { if (!sealed) state = resourceCleanupEvent(state, { token: 1, operation, kind: 'FAILED' }); }
      }
      if (!sealed) {
        state.pendingOperations += ports.pendingOperations?.() ?? 0;
        state.lateResults += ports.lateResults?.() ?? 0;
      }
      const summary = await publish();
      if (!summary.closed) throw Error('SINK_CLEANUP_FAILED');
      return summary;
    })();
    return closing;
  };
  return { close, state: () => structuredClone(state), snapshot: reason => publish(reason),
    acquire(resource) {
      if (closing || sealed || !['runtime', 'directory'].includes(resource)) throw Error('SINK_CLEANUP_FAILED');
      state.acquired[resource] = true;
    } };
}

const GLOBAL_MAX_MESSAGES = 128, GLOBAL_MAX_BYTES = 256 * 1024, MESSAGE_MAX_BYTES = 16 * 1024;
const RESPONSE_MAX_BYTES = 64 * 1024, DRAIN_TIMEOUT_MS = 5_000;
const ATTEMPT_ID = 'attempt-5';
const monotonic = () => Number(process.hrtime.bigint() / 1_000_000n);

export async function createWorkerSinkFixture({ tempRoot, attemptId, onTransition, onDiagnostic, onBootFailure, onCleanupController, onCleanup, onPrimaryFailure }) {
  // Caller owns the durably acknowledged BOOT_COPY ENTER before invoking us.
  const { cp, mkdir, readFile, readdir, rm, stat, lstat, realpath, chmod } = await import('node:fs/promises');
  const { join, relative, resolve } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { createHash, randomBytes, randomUUID } = await import('node:crypto');
  const digest = value => createHash('sha256').update(value).digest('hex');
  const exists = path => stat(path).then(() => true, error => error?.code === 'ENOENT' ? false : Promise.reject(error));
  const inventoryTree = async (root, directory = root, names = [], owned = false) => {
    if ((await lstat(directory)).isSymbolicLink() || await realpath(directory) !== directory) throw Error('SINK_SYMLINK_FORBIDDEN');
    if (owned) await chmod(directory, 0o700);
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink() || await realpath(path) !== path) throw Error('SINK_SYMLINK_FORBIDDEN');
      if (entry.isDirectory()) await inventoryTree(root, path, names, owned);
      else if (entry.isFile()) { if (owned) await chmod(path, 0o600); names.push(relative(root, path)); }
      else throw Error('SINK_ARTIFACT_ENTRY_INVALID');
    }
    return names;
  };
  if (attemptId !== ATTEMPT_ID || typeof tempRoot !== 'string' || resolve(tempRoot) !== tempRoot
    || typeof onTransition !== 'function' || typeof onDiagnostic !== 'function' || typeof onBootFailure !== 'function') throw new Error('SINK_FIXTURE_CONTEXT_INVALID');
  const runDirectory = join(tempRoot, 'worker-runtime');
  const serverDirectory = join(runDirectory, 'server');
  const clientDirectory = join(runDirectory, 'client');
  const sourceServer = new URL('../../dist/server/', import.meta.url);
  const sourceClient = new URL('../../dist/client/', import.meta.url);
  const drizzleDirectory = new URL('../../drizzle/', import.meta.url);
  const secret = randomBytes(32).toString('hex');
  const captures = [];
  const pendingOperations = new Set();
  let lateResults = 0;
  let privateEntry403Validated = false;
  const egress = { attempts: 0, denied: 0, canary: 0 };
  const overflow = { globalMessages: false, globalBytes: false, messageBytes: false };
  let capturedBytes = 0;
  let maxMessageBytesObserved = 0;
  let runtime;
  let worker;
  let database;
  let storageEnabled = true;
  let failurePublished = false;
  const cleanupAdapter = createCleanupAdapter({ dispose: () => runtime.dispose(), remove: () => rm(runDirectory, { recursive: true, force: true }),
      absent: async () => !(await exists(runDirectory)), pendingOperations: () => pendingOperations.size, lateResults: () => lateResults },
      { runtime: false, directory: false }, { onSnapshot: onCleanup });
  onCleanupController?.(cleanupAdapter);
  const cleanupOwned = cleanupAdapter.close;
  let admissionLimit = 100;

  const handleStructuredLogs = log => {
    const message = typeof log.message === 'string' ? log.message : '';
    const messageBytes = Buffer.byteLength(message, 'utf8');
    maxMessageBytesObserved = Math.max(maxMessageBytesObserved, messageBytes);
    if (captures.length >= GLOBAL_MAX_MESSAGES) { overflow.globalMessages = true; return; }
    if (messageBytes > MESSAGE_MAX_BYTES) { overflow.messageBytes = true; return; }
    if (capturedBytes + messageBytes > GLOBAL_MAX_BYTES) { overflow.globalBytes = true; return; }
    captures.push({ timestamp: log.timestamp, level: log.level, message, messageBytes });
    capturedBytes += messageBytes;
  };

  const denyEgress = async request => {
    const canary = new URL(request.url).hostname === 'sink-egress-canary.invalid';
    if (canary) await onDiagnostic('EGRESS_CALLBACK_ENTER');
    egress.attempts += 1;
    if (canary) egress.canary += 1;
    egress.denied += 1;
    if (canary) await onDiagnostic('EGRESS_CALLBACK_RETURN');
    return new Response('QA egress denied', { status: 403 });
  };

  try {
    if ((await lstat(tempRoot)).isSymbolicLink() || await realpath(tempRoot) !== tempRoot) throw Error('SINK_TEMP_ROOT_INVALID');
    await inventoryTree(resolve(fileURLToPath(sourceServer)));
    await inventoryTree(resolve(fileURLToPath(sourceClient)));
    await mkdir(runDirectory, { recursive: false, mode: 0o700 });
    cleanupAdapter.acquire('directory');
    await Promise.all([
      cp(sourceServer, serverDirectory, { recursive: true, dereference: false }),
      cp(sourceClient, clientDirectory, { recursive: true, dereference: false }),
    ]);
    await onTransition('BOOT_COPY', 'COMPLETE');
    await onTransition('BOOT_CONFIG', 'ENTER');
    const config = JSON.parse(await readFile(join(serverDirectory, 'wrangler.json'), 'utf8'));
    const moduleNames = (await inventoryTree(serverDirectory, serverDirectory, [], true)).filter(name => /\.(?:mjs|js)$/.test(name)).sort((a, b) =>
      a === config.main ? -1 : b === config.main ? 1 : a.localeCompare(b));
    if (!moduleNames.includes('index.js') || config.main !== 'index.js') throw new Error('SINK_COMPILED_ENTRY_MISSING');

    await inventoryTree(clientDirectory, clientDirectory, [], true);
    const qaEntry = ENTRY_SOURCE;
    const privateRequestSource = await readFile(new URL('../../qa/saas-01-worker-sink-checkpoint/attempt5-private-request.mjs', import.meta.url), 'utf8');
    const input = () => ({ tempRoot, runDirectory, serverDirectory, clientDirectory,
      compatibilityDate: config.compatibility_date, compatibilityFlags: config.compatibility_flags,
      moduleNames, privateRequestSource, token: secret, handleStructuredLogs, denyEgress,
      storageEnabled, admissionLimit });
    const moduleInventory = await validateOwnedInventory(input(), { realpath, lstat: async path => {
      const info = await lstat(path); return { symlink: info.isSymbolicLink(), directory: info.isDirectory() };
    }, readText: path => readFile(path, 'utf8'), sha256: digest });
    buildOptions(input());
    await onTransition('BOOT_CONFIG', 'COMPLETE');
    await onTransition('BOOT_MINIFLARE', 'ENTER');
    // This import is reachable only by the explicitly called future real adapter.
    const { Miniflare, convertV4MiniflareOptions } = await import('miniflare');
    const options = () => {
      const value = convertV4MiniflareOptions(buildOptions(input()));
      projectConvertedManifest(value, input(), moduleInventory);
      return value;
    };
    runtime = new Miniflare(options());
    cleanupAdapter.acquire('runtime');
    await onTransition('BOOT_MINIFLARE', 'COMPLETE');
    await onTransition('BOOT_DB', 'ENTER');
    const boot = await bootWithAdapters({ ready: () => runtime.ready,
      getWorker: () => runtime.getWorker('qa-worker-sink'), getD1: () => runtime.getD1Database('DB', 'qa-worker-sink'),
      onPrimaryError: onPrimaryFailure,
      publishFailure: async state => { failurePublished = true; return onBootFailure(state); }, cleanup: cleanupOwned });
    if (boot.state.primaryFailure !== null) throw boot.primaryError;
    worker = boot.worker; database = boot.database;
    await onTransition('BOOT_DB', 'COMPLETE');
    await onTransition('BOOT_MIGRATE', 'ENTER');
    const { drizzle } = await import('drizzle-orm/d1');
    const { migrate } = await import('drizzle-orm/d1/migrator');
    await migrate(drizzle(database), { migrationsFolder: drizzleDirectory.pathname });
    await onTransition('BOOT_MIGRATE', 'COMPLETE');

    const reconfigure = async ({ nextAdmissionLimit = admissionLimit, nextStorageEnabled = storageEnabled }) => {
      admissionLimit = nextAdmissionLimit;
      storageEnabled = nextStorageEnabled;
      await runtime.setOptions(options());
      worker = await runtime.getWorker('qa-worker-sink');
      database = storageEnabled ? await runtime.getD1Database('DB', 'qa-worker-sink') : undefined;
    };
    const bounded = async (start, timeoutMs, code) => {
      const controller = new AbortController();
      const marker = Symbol('pending'); pendingOperations.add(marker);
      const outcome = await rpcDeadline({
        start: async () => { try { return await start(controller.signal); } finally { pendingOperations.delete(marker); } },
        now: monotonic, schedule: setTimeout, cancel: clearTimeout, deadlineMs: monotonic() + timeoutMs,
        abort: () => controller.abort(), onLate: () => { lateResults += 1; },
      });
      if (outcome.status !== 'RETURNED') {
        if (!outcome.pending) pendingOperations.delete(marker);
        if (outcome.timedOut) await onDiagnostic('DEADLINE', code === 'SINK_DRAIN_DEADLINE' ? 'DRAIN_DEADLINE' : 'RPC_DEADLINE', { deadlineMs: outcome.deadlineMs });
        throw new Error(outcome.timedOut ? code : 'SINK_RPC_REJECTED');
      }
      return outcome.value;
    };
    const command = (value, signal) => (async () => {
      const encoded = JSON.stringify(value);
      if (Buffer.byteLength(encoded) > 1024 * 1024) throw new Error('SINK_REQUEST_BUDGET');
      // worker.fetch is the explicit asynchronous Miniflare dispatch path. No worker.qa RPC.
      const response = await worker.fetch(new Request('https://sink.qa.invalid' + PRIVATE_ROUTE, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-qa-sink-token': secret }, body: encoded, signal,
      }));
      if (response.status !== 200) throw new Error('SINK_PRIVATE_ENTRY_REJECTED');
      const reader = response.body.getReader(); const chunks = []; let length = 0;
      for (;;) { const part = await reader.read(); if (part.done) break; length += part.value.byteLength;
        if (length > RESPONSE_MAX_BYTES) { await reader.cancel(); throw new Error('SINK_RESPONSE_BUDGET'); } chunks.push(part.value); }
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    })();
    const unauthorized = await bounded(async signal => {
      const response = await worker.fetch(new Request('https://sink.qa.invalid' + PRIVATE_ROUTE, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-qa-sink-token': '0'.repeat(64) === secret ? '1'.repeat(64) : '0'.repeat(64) },
        body: JSON.stringify({ op: 'EGRESS_CANARY' }), signal,
      }));
      if (response.status !== 403) throw new Error('SINK_PRIVATE_ENTRY_INVALID');
      const reader = response.body?.getReader(); let bytes = 0;
      if (reader) for (;;) { const part = await reader.read(); if (part.done) break; bytes += part.value.byteLength;
        if (bytes > RESPONSE_MAX_BYTES) { await reader.cancel(); throw new Error('SINK_RESPONSE_BUDGET'); } }
      return true;
    }, DRAIN_TIMEOUT_MS, 'SINK_RPC_DEADLINE');
    privateEntry403Validated = unauthorized === true;
    const dispatch = async ({ method = 'GET', path = '/api/v1/account', headers = [], body }) => {
      const result = await bounded(signal => command({ op: 'DISPATCH', case: 'NORMAL', request: {
        url: `https://sink.qa.invalid${path}`, method, headers, body: body === undefined ? null : JSON.stringify(body),
      } }, signal), DRAIN_TIMEOUT_MS, 'SINK_RPC_DEADLINE');
      if (!Array.isArray(result.bytes) || result.bytes.length > RESPONSE_MAX_BYTES
        || result.bytes.some(value => !Number.isInteger(value) || value < 0 || value > 255)) throw new Error('SINK_RESPONSE_BUDGET');
      const response = new Response([204, 205, 304].includes(result.status) ? null : new Uint8Array(result.bytes),
        { status: result.status, headers: result.headers });
      return { status: response.status, headers: Object.fromEntries(response.headers), body: await response.json(), responseBytes: result.bytes.length };
    };
    const drain = async (trace = false) => {
      if (trace) await onDiagnostic('DRAIN_ENTER');
      const result = await bounded(async signal => {
        const marker = randomUUID();
        const answer = await command({ op: 'DRAIN', marker }, signal);
        if (answer?.ok !== true) throw new Error('SINK_DRAIN_REJECTED');
        const expected = JSON.stringify({ qa: 'sink-drain', marker, version: 1 });
        while (!captures.some(entry => entry.message === expected)) {
          if (signal.aborted) throw new Error('SINK_DRAIN_DEADLINE');
          await new Promise(resolveWait => setTimeout(resolveWait, 5));
        }
        return expected;
      }, DRAIN_TIMEOUT_MS, 'SINK_DRAIN_DEADLINE');
      if (trace) await onDiagnostic('DRAIN_RETURN');
      return result;
    };
    const channelCanaries = async () => {
      const result = await bounded(signal => command({ op: 'CHANNEL_CANARIES' }, signal), DRAIN_TIMEOUT_MS, 'SINK_RPC_DEADLINE');
      if (result?.ok !== true) throw new Error('SINK_CHANNEL_CANARY_REJECTED');
    };
    const egressCanary = async () => {
      await onDiagnostic('EGRESS_REQUEST_ENTER');
      try {
        const result = await bounded(signal => command({ op: 'EGRESS_CANARY' }, signal), DRAIN_TIMEOUT_MS, 'SINK_RPC_DEADLINE');
        if (result?.ok !== true || result.status !== 403) throw new Error('SINK_EGRESS_CANARY_REJECTED');
        await onDiagnostic('FETCH_RETURN');
      } catch (error) { await onDiagnostic('FETCH_REJECT', 'RPC_REJECTED'); throw error; }
    };
    const suspendAccount = async accountId => {
      const result = await database.prepare("UPDATE accounts SET status='suspended' WHERE id=? AND status='active'").bind(accountId).run();
      if (result.meta.changes !== 1) throw new Error('SINK_SUSPEND_CAS_FAILED');
    };
    const setRateLimited = async () => {
      await reconfigure({ nextAdmissionLimit: 1 });
      const currentWindow = Math.floor(Date.now() / 60_000);
      const statements = [currentWindow, currentWindow + 1].map(window => {
        const key = digest(JSON.stringify(['rate-v2', 'admission', ['global'], window]));
        return database.prepare(`INSERT INTO rate_limit_buckets (bucket_key,hits,expires_at) VALUES (?,1,?)
          ON CONFLICT(bucket_key) DO UPDATE SET hits=CASE WHEN hits<1 THEN 1 ELSE hits END`).bind(key, (window + 1) * 60_000);
      });
      const seeded = await database.batch(statements);
      if (seeded.some(result => !result.success)) throw new Error('SINK_RATE_SEED_FAILED');
    };

    return {
      dispatch, drain, channelCanaries, egressCanary, suspendAccount, setRateLimited,
      removeStorage: () => reconfigure({ nextStorageEnabled: false }),
      captures: () => captures.map(entry => ({ ...entry })),
      budgets: () => ({ global: { messages: captures.length, bytes: capturedBytes, maximumMessages: GLOBAL_MAX_MESSAGES, maximumBytes: GLOBAL_MAX_BYTES },
        message: { maximumBytes: MESSAGE_MAX_BYTES, maximumObservedBytes: maxMessageBytesObserved }, response: { maximumBytes: RESPONSE_MAX_BYTES }, overflow: { ...overflow } }),
      egress: () => ({ ...egress }),
      runtimeDescriptor: () => ({ attemptId, generatedEntrySha256: digest(qaEntry), compiledModules: moduleNames.length,
        compatibilityDate: config.compatibility_date, compatibilityFlags: [...(config.compatibility_flags ?? [])],
        transport: 'EXPLICIT_ASYNC_WORKER_FETCH', privateBoundarySha256: digest(privateRequestSource), privateEntry403Validated, pendingOperations: pendingOperations.size, lateResults }),
      close: cleanupOwned,
      cleanupState: () => cleanupAdapter?.state() ?? null,
    };
  } catch (error) {
    onPrimaryFailure?.(error);
    if (!failurePublished) {
      failurePublished = true;
      try { await onDiagnostic('STAGE_FAILED', 'UNKNOWN'); } catch { /* No false durability or invented boot suboperation. */ }
    }
    try { await cleanupOwned(); } catch { /* Original error retained; cleanup state is never declared successful. */ }
    throw error;
  }
}
