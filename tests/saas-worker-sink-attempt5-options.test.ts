import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
// Synthetic objects only: never import Miniflare, converter, fixture, runner or runtime.
// @ts-expect-error Pure ESM contract deliberately has no separate declaration artifact.
import { buildOptions } from '../qa/saas-01-worker-sink-checkpoint/attempt5-options.mjs';
// @ts-expect-error Pure ESM source is data, not an executed Worker.
import { ENTRY_SOURCE } from '../qa/saas-01-worker-sink-checkpoint/attempt5-entry-source.mjs';
// @ts-expect-error Pure ESM manifest validator.
import { validateConvertedManifest, projectConvertedManifest, validateInventory } from '../qa/saas-01-worker-sink-checkpoint/attempt5-manifest-contract.mjs';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const input = () => ({ tempRoot: '/synthetic/owned', runDirectory: '/synthetic/owned/worker-runtime',
  serverDirectory: '/synthetic/owned/worker-runtime/server', clientDirectory: '/synthetic/owned/worker-runtime/client',
  compatibilityDate: '2026-10-06', compatibilityFlags: ['nodejs_compat'],
  moduleNames: ['index.js', '_next/static/framework~index-A1.js'], privateRequestSource: 'synthetic private helper',
  token: 'a'.repeat(64), handleStructuredLogs: (): unknown => { throw Error('callback invoked'); },
  denyEgress: (): unknown => { throw Error('callback invoked'); }, storageEnabled: true, admissionLimit: 100 });
const inventory = () => input().moduleNames.map(name => ({ name, realpath: `${input().serverDirectory}/${name}`,
  symlink: false, contents: `synthetic ${name}`, bytes: Buffer.byteLength(`synthetic ${name}`), sha256: hash(`synthetic ${name}`) }));
// Explicitly synthetic converter shape. These tests do not establish converter compatibility.
function syntheticConverted(source = input()) {
  const options = buildOptions(source), worker = options.workers[0];
  return { host: options.host, port: options.port, inspectorPort: options.inspectorPort,
    logRequests: false, telemetry: { enabled: false }, handleStructuredLogs: source.handleStructuredLogs,
    unsafeDevRegistryPath: options.unsafeDevRegistryPath, resourcePersistencePath: options.resourcePersistencePath,
    resourceTmpPath: options.resourceTmpPath, workers: [{ config: { name: 'qa-worker-sink',
      compatibilityDate: source.compatibilityDate, compatibilityFlags: source.compatibilityFlags,
      manifest: { mainModule: 'qa-sink-entry.mjs', modulesRoot: source.serverDirectory,
        modules: Object.fromEntries(worker.modules.map((module: {path: string; contents?: string}) => {
          const name = module.path.slice(source.serverDirectory.length + 1);
          return [name, { type: 'esm', contents: module.contents ?? inventory().find(row => row.name === name)?.contents }];
        })) }, exports: {}, assets: { directory: source.clientDirectory, hasUserWorker: true, runWorkerFirst: true },
      env: { ...Object.fromEntries(Object.entries(worker.bindings).map(([name, value]) => [name, { type: 'text', value }])),
        ...(source.storageEnabled ? { DB: { type: 'd1', id: 'qa-worker-sink-ephemeral' } } : {}), ASSETS: { type: 'assets' } } },
    dev: { rootPath: source.serverDirectory, unsafeRegisterWorker: false,
      outboundService: { type: 'fetcher', handler: source.denyEgress } } }] };
}

test('one shared builder preserves wrapper/helper order, identity, policy, flags, assets and callbacks', () => {
  const source = input(), options = buildOptions(source), worker = options.workers[0];
  assert.equal(options.workers.length, 1); assert.equal(worker.name, 'qa-worker-sink');
  assert.equal(worker.modules[0].contents, ENTRY_SOURCE);
  assert.equal(worker.modules[0].path, `${source.serverDirectory}/qa-sink-entry.mjs`);
  assert.equal(worker.modules[1].contents, source.privateRequestSource);
  assert.equal(worker.modules[3].path, `${source.serverDirectory}/_next/static/framework~index-A1.js`);
  assert.equal(worker.outboundService, source.denyEgress); assert.equal(options.handleStructuredLogs, source.handleStructuredLogs);
  assert.deepEqual(worker.d1Databases, { DB: 'qa-worker-sink-ephemeral' });
  assert.deepEqual(worker.compatibilityFlags, ['nodejs_compat']);
  assert.deepEqual(worker.assets, { directory: source.clientDirectory, binding: 'ASSETS', run_worker_first: true, routerConfig: { has_user_worker: true } });
  assert.equal(worker.bindings.FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED, 'false');
  assert.equal(JSON.parse(worker.bindings.FOLEGO_SAAS_RATE_LIMITS).admission.limit, 100);
  assert.equal(ENTRY_SOURCE.includes("import compiled from './index.js'"), true);
  assert.equal(ENTRY_SOURCE.includes("from './qa-private-request.mjs'"), true);
  assert.equal(ENTRY_SOURCE.includes('const {QA_SINK_RPC_TOKEN,...productEnv}=this.env'), true);
});

test('normal, limited and storage-disabled variants use the same builder without changing other budgets', () => {
  const source = input();
  const normal = buildOptions(source), limited = buildOptions({ ...source, admissionLimit: 1 });
  const disabled = buildOptions({ ...source, storageEnabled: false });
  assert.equal(JSON.parse(limited.workers[0].bindings.FOLEGO_SAAS_RATE_LIMITS).admission.limit, 1);
  assert.equal(JSON.parse(limited.workers[0].bindings.FOLEGO_SAAS_RATE_LIMITS).health.limit, 100);
  assert.equal(Object.hasOwn(disabled.workers[0], 'd1Databases'), false);
  assert.deepEqual(normal.workers[0].modules, disabled.workers[0].modules);
  assert.equal(validateConvertedManifest(syntheticConverted({ ...source, admissionLimit: 1 }), { ...source, admissionLimit: 1 }, inventory()), true);
  assert.equal(validateConvertedManifest(syntheticConverted({ ...source, storageEnabled: false }), { ...source, storageEnabled: false }, inventory()), true);
});

test('closed inputs reject hidden data, accessors, extras, changed compatibility and lexical escapes', () => {
  let reads = 0;
  for (const source of [{ ...input(), tokenExtra: 'secret' }, { ...input(), runDirectory: '/elsewhere' },
    { ...input(), serverDirectory: `${input().runDirectory}/../escape` }, { ...input(), compatibilityDate: '2026-10-07' },
    { ...input(), compatibilityFlags: ['nodejs_compat', 'extra'] }, { ...input(), admissionLimit: 0 },
    Object.defineProperty(input(), 'token', { get() { reads++; return 'secret'; } }),
    Object.defineProperty(input(), Symbol('secret'), { value: 'secret' })]) {
    assert.throws(() => buildOptions(source), /ATTEMPT5_OPTIONS_INVALID/);
  }
  assert.equal(reads, 0);
});

test('inventory validates exact names, hashes/bytes and adapter-reported realpaths/symlinks without I/O', () => {
  assert.equal(validateInventory(input(), inventory()), true);
  for (const rows of [[], [...inventory(), inventory()[0]], inventory().map(row => ({ ...row, symlink: true })),
    inventory().map(row => ({ ...row, realpath: '/escaped/file.js' })), inventory().map(row => ({ ...row, sha256: 'b'.repeat(64) })),
    inventory().map(row => ({ ...row, bytes: row.bytes + 1 }))]) {
    assert.equal(validateInventory(input(), rows), false);
  }
});

test('converted object projection preserves references/content while emitting only sanitized identities and hashes', () => {
  const source = input(), converted = syntheticConverted(source);
  assert.equal(validateConvertedManifest(converted, source, inventory()), true);
  const projected = projectConvertedManifest(converted, source, inventory());
  assert.equal(projected.v, 5); assert.equal(projected.attemptId, 'attempt-5');
  assert.equal(projected.mainModule, 'qa-sink-entry.mjs'); assert.equal(projected.modules.length, 4);
  const encoded = JSON.stringify(projected);
  for (const secret of [source.token, source.serverDirectory, source.privateRequestSource, ENTRY_SOURCE]) assert.equal(encoded.includes(secret), false);
});

test('helper-first/index-first, callback replacement, remote DB and altered content cannot pass projection', () => {
  const source = input();
  for (const change of [
    (v: ReturnType<typeof syntheticConverted>) => { v.workers[0].config.manifest.mainModule = 'qa-private-request.mjs'; },
    (v: ReturnType<typeof syntheticConverted>) => { v.workers[0].config.manifest.mainModule = 'index.js'; },
    (v: ReturnType<typeof syntheticConverted>) => { v.workers[0].dev.outboundService.handler = () => {}; },
    (v: ReturnType<typeof syntheticConverted>) => { Object.assign(v.workers[0].config.env.DB!, { remote: true }); },
    (v: ReturnType<typeof syntheticConverted>) => { Object.assign(v.workers[0].dev, { remoteProxyConnectionString: 'private' }); },
    (v: ReturnType<typeof syntheticConverted>) => { v.workers[0].config.manifest.modules['index.js'].contents = 'tampered'; },
    (v: ReturnType<typeof syntheticConverted>) => { Object.assign(v.workers[0].config.env, { EXTRA: { type: 'text', value: 'private' } }); },
  ]) {
    const converted = syntheticConverted(source); change(converted);
    assert.equal(validateConvertedManifest(converted, source, inventory()), false);
    assert.throws(() => projectConvertedManifest(converted, source, inventory()), /ATTEMPT5_MANIFEST_INVALID/);
  }
});
