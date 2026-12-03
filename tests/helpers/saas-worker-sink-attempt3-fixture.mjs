import { cp, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { drizzle } from 'drizzle-orm/d1';
import { migrate } from 'drizzle-orm/d1/migrator';

const GLOBAL_MAX_MESSAGES = 128;
const GLOBAL_MAX_BYTES = 256 * 1024;
const MESSAGE_MAX_BYTES = 16 * 1024;
const RESPONSE_MAX_BYTES = 64 * 1024;
const DRAIN_TIMEOUT_MS = 5_000;
const CATEGORIES = ['admission', 'health', 'read', 'mutation', 'restore', 'auth'];
const ATTEMPT_ID = 'attempt-3';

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
export async function createWorkerSinkFixture({ tempRoot, attemptId, onTransition }) {
  if (attemptId !== ATTEMPT_ID || typeof tempRoot !== 'string' || resolve(tempRoot) !== tempRoot
    || typeof onTransition !== 'function') throw new Error('SINK_FIXTURE_CONTEXT_INVALID');
  const runDirectory = join(tempRoot, 'worker-runtime');
  const serverDirectory = join(runDirectory, 'server');
  const clientDirectory = join(runDirectory, 'client');
  const sourceServer = new URL('../../dist/server/', import.meta.url);
  const sourceClient = new URL('../../dist/client/', import.meta.url);
  const drizzleDirectory = new URL('../../drizzle/', import.meta.url);
  const secret = randomBytes(32).toString('hex');
  const captures = [];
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
    egress.attempts += 1;
    if (new URL(request.url).hostname === 'sink-egress-canary.invalid') egress.canary += 1;
    egress.denied += 1;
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
const OPS=new Set(['CHANNEL_CANARIES','EGRESS_CANARY','DISPATCH','DRAIN']);
const CASES=new Set(['NORMAL']);
const reject=()=>({status:403,headers:[],bytes:new Uint8Array()});
export default class extends WorkerEntrypoint {
  fetch(){return new Response('Private QA runtime',{status:403});}
  async qa(secret,command){
    if(secret!==this.env.QA_SINK_RPC_TOKEN||!command||!OPS.has(command.op))return reject();
    if(command.op==='CHANNEL_CANARIES'){
      console.log(JSON.stringify({qa:'sink-channel',channel:'stdout',version:1}));
      console.error(JSON.stringify({qa:'sink-channel',channel:'stderr',version:1}));
      return {ok:true};
    }
    if(command.op==='EGRESS_CANARY'){
      const response=await fetch('https://sink-egress-canary.invalid/probe');
      return {ok:true,status:response.status};
    }
    if(command.op==='DRAIN'){
      if(typeof command.marker!=='string'||!/^[a-f0-9-]{36}$/.test(command.marker))return reject();
      console.log(JSON.stringify({qa:'sink-drain',marker:command.marker,version:1}));
      return {ok:true};
    }
    if(!CASES.has(command.case)||!command.request||typeof command.request.url!=='string')return reject();
    const input=command.request;
    const request=new Request(input.url,{method:input.method,headers:input.headers,...(['GET','HEAD'].includes(input.method)?{}:{body:input.bytes})});
    const {QA_SINK_RPC_TOKEN,...productEnv}=this.env;
    const response=await compiled.fetch(request,productEnv,this.ctx);
    return {status:response.status,headers:[...response.headers],bytes:new Uint8Array(await response.arrayBuffer())};
  }
}`;
    const modules = [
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
    const command = async value => worker.qa(secret, value);
    const dispatch = async ({ method = 'GET', path = '/api/v1/account', headers = [], body }) => {
      const result = await command({ op: 'DISPATCH', case: 'NORMAL', request: {
        url: `https://sink.qa.invalid${path}`, method, headers,
        bytes: body === undefined ? new Blob([]) : new Blob([JSON.stringify(body)]),
      } });
      if (!(result.bytes instanceof Uint8Array) || result.bytes.byteLength > RESPONSE_MAX_BYTES) throw new Error('SINK_RESPONSE_BUDGET');
      const response = new Response([204, 205, 304].includes(result.status) ? null : result.bytes,
        { status: result.status, headers: result.headers });
      return { status: response.status, headers: Object.fromEntries(response.headers), body: await response.json(), responseBytes: result.bytes.byteLength };
    };
    const drain = async () => {
      const marker = randomUUID();
      const started = Date.now();
      const result = await command({ op: 'DRAIN', marker });
      if (result?.ok !== true) throw new Error('SINK_DRAIN_REJECTED');
      const expected = JSON.stringify({ qa: 'sink-drain', marker, version: 1 });
      while (!captures.some(entry => entry.message === expected)) {
        if (Date.now() - started >= DRAIN_TIMEOUT_MS) throw new Error('SINK_DRAIN_TIMEOUT');
        await new Promise(resolveWait => setTimeout(resolveWait, 5));
      }
      return expected;
    };
    const channelCanaries = async () => {
      const result = await command({ op: 'CHANNEL_CANARIES' });
      if (result?.ok !== true) throw new Error('SINK_CHANNEL_CANARY_REJECTED');
    };
    const egressCanary = async () => {
      const result = await command({ op: 'EGRESS_CANARY' });
      if (result?.ok !== true || result.status !== 403) throw new Error('SINK_EGRESS_CANARY_REJECTED');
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
        compatibilityDate: config.compatibility_date, compatibilityFlags: [...(config.compatibility_flags ?? [])] }),
      async close() {
        if (closed) return { closed, disposed, removed };
        await runtime.dispose(); disposed = true;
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
