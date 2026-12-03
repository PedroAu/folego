import { cp, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { drizzle } from 'drizzle-orm/d1';
import { migrate } from 'drizzle-orm/d1/migrator';
import { rpcDeadline } from '../../qa/saas-01-worker-sink-checkpoint/attempt4-supervisor.mjs';

const GLOBAL_MAX_MESSAGES = 128;
const GLOBAL_MAX_BYTES = 256 * 1024;
const MESSAGE_MAX_BYTES = 16 * 1024;
const RESPONSE_MAX_BYTES = 64 * 1024;
const DRAIN_TIMEOUT_MS = 5_000;
const CATEGORIES = ['admission', 'health', 'read', 'mutation', 'restore', 'auth'];
const ATTEMPT_ID = 'attempt-4';

const monotonic = () => Number(process.hrtime.bigint() / 1_000_000n);
const digest = value => createHash('sha256').update(value).digest('hex');
const policy = admission => JSON.stringify(Object.fromEntries(CATEGORIES.map(category => [
  category, { limit: category === 'admission' ? admission : 100, windowMs: 60_000 },
])));
const exists = path => stat(path).then(() => true, error => error?.code === 'ENOENT' ? false : Promise.reject(error));

async function inventory(root, directory = root, output = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error('SINK_SYMLINK_FORBIDDEN');
    if (entry.isDirectory()) await inventory(root, path, output);
    else if (entry.isFile()) output.push(relative(root, path));
    else throw new Error('SINK_ARTIFACT_ENTRY_INVALID');
  }
  return output;
}

/** QA-only Workerd fixture. Product modules are loaded exclusively from the compiled dist bundle. */
export async function createWorkerSinkFixture({ tempRoot, attemptId, onTransition, onDiagnostic }) {
  if (attemptId !== ATTEMPT_ID || typeof tempRoot !== 'string' || resolve(tempRoot) !== tempRoot
    || typeof onTransition !== 'function' || typeof onDiagnostic !== 'function') throw new Error('SINK_FIXTURE_CONTEXT_INVALID');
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
  let closed = false;
  let disposed = false;
  let removed = false;
  let storageEnabled = true;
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
    await onTransition('BOOT_COPY', 'ENTER');
    await mkdir(runDirectory, { recursive: false, mode: 0o700 });
    await Promise.all([
      cp(sourceServer, serverDirectory, { recursive: true, dereference: false }),
      cp(sourceClient, clientDirectory, { recursive: true, dereference: false }),
    ]);
    await onTransition('BOOT_COPY', 'COMPLETE');
    await onTransition('BOOT_CONFIG', 'ENTER');
    const config = JSON.parse(await readFile(join(serverDirectory, 'wrangler.json'), 'utf8'));
    const moduleNames = (await inventory(serverDirectory)).filter(name => /\.(?:mjs|js)$/.test(name)).sort((a, b) =>
      a === config.main ? -1 : b === config.main ? 1 : a.localeCompare(b));
    if (!moduleNames.includes('index.js') || config.main !== 'index.js') throw new Error('SINK_COMPILED_ENTRY_MISSING');
    await onTransition('BOOT_CONFIG', 'COMPLETE');

    const qaEntry = `import { WorkerEntrypoint } from 'cloudflare:workers';
import compiled from './index.js';
import { validatePrivateRequest, encodePrivateResponse, REQUEST_BYTES } from './qa-private-request.mjs';
const reject=()=>new Response('Private QA runtime',{status:403});
const reply=value=>{const bytes=encodePrivateResponse(value);return bytes?new Response(bytes,{headers:{'content-type':'application/json'}}):new Response(null,{status:413});};
export default class extends WorkerEntrypoint {
  async fetch(request){
    const reader=request.body?.getReader();const chunks=[];let length=0;
    if(reader)for(;;){const part=await reader.read();if(part.done)break;length+=part.value.byteLength;if(length>REQUEST_BYTES){await reader.cancel();return reject();}chunks.push(part.value);}
    const all=new Uint8Array(length);let offset=0;for(const part of chunks){all.set(part,offset);offset+=part.byteLength;}
    const validation=validatePrivateRequest({url:request.url,method:request.method,headers:[...request.headers],body:all},this.env.QA_SINK_RPC_TOKEN);
    if(!validation.ok)return reject();const command=validation.command;
    const keys=Object.keys(command).sort().join(',');
    if(command.op==='CHANNEL_CANARIES'){
      if(keys!=='op')return reject();
      console.log(JSON.stringify({qa:'sink-channel',channel:'stdout',version:1}));
      console.error(JSON.stringify({qa:'sink-channel',channel:'stderr',version:1}));return reply({ok:true});
    }
    if(command.op==='EGRESS_CANARY'){
      if(keys!=='op')return reject();
      const response=await fetch('https://sink-egress-canary.invalid/probe');
      return reply({ok:true,status:response.status});
    }
    if(command.op==='DRAIN'){
      if(keys!=='marker,op'||typeof command.marker!=='string'||!/^[a-f0-9-]{36}$/.test(command.marker))return reject();
      console.log(JSON.stringify({qa:'sink-drain',marker:command.marker,version:1}));return reply({ok:true});
    }
    if(keys!=='case,op,request'||command.case!=='NORMAL'||!command.request)return reject();
    const input=command.request;
    if(Object.keys(input).sort().join(',')!=='body,headers,method,url'||typeof input.url!=='string'
      ||!['GET','PUT'].includes(input.method)||!Array.isArray(input.headers)
      ||(input.body!==null&&typeof input.body!=='string'))return reject();
    const target=new URL(input.url);if(target.origin!=='https://sink.qa.invalid'||!['/api/v1/account','/api/v1/finance/snapshot'].includes(target.pathname))return reject();
    const productRequest=new Request(input.url,{method:input.method,headers:input.headers,...(['GET','HEAD'].includes(input.method)?{}:{body:input.body})});
    const {QA_SINK_RPC_TOKEN,...productEnv}=this.env;
    const response=await compiled.fetch(productRequest,productEnv,this.ctx);
    const responseReader=response.body?.getReader();const output=[];let responseLength=0;
    if(responseReader)for(;;){const part=await responseReader.read();if(part.done)break;responseLength+=part.value.byteLength;if(responseLength>65536){await responseReader.cancel();return new Response(null,{status:413});}output.push(...part.value);}
    return reply({status:response.status,headers:[...response.headers],bytes:output});
  }
}`;
    const privateRequestSource = await readFile(new URL('../../qa/saas-01-worker-sink-checkpoint/attempt4-private-request.mjs', import.meta.url), 'utf8');
    const modules = [
      { type: 'ESModule', path: join(serverDirectory, 'qa-private-request.mjs'), contents: privateRequestSource },
      { type: 'ESModule', path: join(serverDirectory, 'qa-sink-entry.mjs'), contents: qaEntry },
      ...moduleNames.map(name => ({ type: 'ESModule', path: join(serverDirectory, name) })),
    ];
    const options = () => convertV4MiniflareOptions({
      host: '127.0.0.1', port: 0, inspectorPort: 0, logRequests: false,
      telemetry: { enabled: false }, handleStructuredLogs,
      unsafeDevRegistryPath: join(runDirectory, 'registry'),
      resourcePersistencePath: join(runDirectory, 'state'),
      resourceTmpPath: join(runDirectory, 'runtime-tmp'),
      workers: [{
        name: 'qa-worker-sink', unsafeRegisterWorker: false, modules, modulesRoot: serverDirectory,
        compatibilityDate: config.compatibility_date, compatibilityFlags: config.compatibility_flags,
        ...(storageEnabled ? { d1Databases: { DB: 'qa-worker-sink-ephemeral' } } : {}),
        bindings: {
          QA_SINK_RPC_TOKEN: secret,
          FOLEGO_SAAS_V2_READ_ENABLED: 'true',
          FOLEGO_SAAS_V2_WRITE_ENABLED: 'true',
          FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED: 'false',
          FOLEGO_SAAS_RATE_LIMITS: policy(admissionLimit),
        },
        assets: { directory: clientDirectory, binding: 'ASSETS', run_worker_first: true, routerConfig: { has_user_worker: true } },
        outboundService: denyEgress,
      }],
    });
    await onTransition('BOOT_MINIFLARE', 'ENTER');
    runtime = new Miniflare(options());
    await onTransition('BOOT_MINIFLARE', 'COMPLETE');
    await onTransition('BOOT_DB', 'ENTER');
    worker = await runtime.getWorker('qa-worker-sink');
    database = await runtime.getD1Database('DB', 'qa-worker-sink');
    await onTransition('BOOT_DB', 'COMPLETE');
    await onTransition('BOOT_MIGRATE', 'ENTER');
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
      const response = await worker.fetch(new Request('https://sink.qa.invalid/__qa/worker-sink/attempt-4', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-qa-sink-token': secret }, body: encoded, signal,
      }));
      if (response.status !== 200) throw new Error('SINK_PRIVATE_ENTRY_REJECTED');
      const reader = response.body.getReader(); const chunks = []; let length = 0;
      for (;;) { const part = await reader.read(); if (part.done) break; length += part.value.byteLength;
        if (length > RESPONSE_MAX_BYTES) { await reader.cancel(); throw new Error('SINK_RESPONSE_BUDGET'); } chunks.push(part.value); }
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    })();
    const unauthorized = await bounded(async signal => {
      const response = await worker.fetch(new Request('https://sink.qa.invalid/__qa/worker-sink/attempt-4', {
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
      async close() {
        if (closed) return { closed, disposed, removed };
        await runtime.dispose(); disposed = true;
        if (pendingOperations.size !== 0) throw new Error('SINK_PENDING_OPERATIONS');
        await rm(runDirectory, { recursive: true, force: true });
        removed = !(await exists(runDirectory));
        if (!removed) throw new Error('SINK_TEMP_REMOVE_UNCONFIRMED');
        closed = disposed && removed;
        return { closed, disposed, removed };
      },
    };
  } catch (error) {
    if (runtime && !disposed) { await runtime.dispose().catch(() => {}); disposed = true; }
    await rm(runDirectory, { recursive: true, force: true }).catch(() => {});
    try { removed = !(await exists(runDirectory)); } catch { removed = false; }
    closed = disposed && removed;
    throw error;
  }
}
