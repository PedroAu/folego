import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { buildOptions } from './attempt5-options.mjs';
import { validateInventory, projectConvertedManifest } from './attempt5-manifest-contract.mjs';
import { isClosedRecord as exact, isDataArray, parseUniqueJson } from './attempt5-private-request.mjs';
import { rpcDeadline } from './attempt5-supervisor.mjs';

export const optionsBuilder = buildOptions;
const GATE_MAXIMUM_MS = 20_000, FINALIZE_RESERVE_MS = 3_000, OUTPUT_BYTES = 1024, OUTPUT_CHUNKS = 8;
export function isMain(entryURL, argvPath) { return typeof argvPath === 'string' && argvPath.startsWith('/') && pathToFileURL(argvPath).href === entryURL; }
const verified = value => exact(value, ['verified', 'networkDenied', 'extraSubprocessDenied', 'filesystemConfined'])
  && Object.values(value).every(item => item === true);
const sha = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const VARIANTS = Object.freeze([{ id: 'normal', storageEnabled: true, admissionLimit: 100 },
  { id: 'rate-limited', storageEnabled: true, admissionLimit: 1 }, { id: 'storage-disabled', storageEnabled: false, admissionLimit: 1 }]);
export const MANIFEST_CHECKS = Object.freeze(['wrapperFirst', 'privateHelperPreserved', 'compiledInventoryExact', 'databaseLocal', 'flagsExact', 'assetsExact', 'egressHandlerExact', 'captureHandlerExact', 'pathsExact']);
const PREFLIGHT_ADAPTER_KEYS = Object.freeze(['context', 'sha256', 'receipt']);
const PREFLIGHT_CONTEXT_KEYS = Object.freeze(['host', 'root', 'inputs', 'trustedInventoryAuthority']);
const PREFLIGHT_RECEIPT_KEYS = Object.freeze(['recordType', 'schemaVersion', 'attemptId', 'mode',
  'converterPreflightAuthorized', 'converterGateAuthorized', 'executionAuthorized']);
const PREFLIGHT_FACTORY_KEYS = Object.freeze(['validateHostFacts', 'validateRootFacts',
  'validateTrustedInventoryAuthority', 'validateInputFacts', 'deriveInputDigests', 'buildPlan',
  'validatePlan', 'validateProfile', 'validateCapabilityProof', 'validateLifecycleReceipt',
  'buildReportExpectation', 'validateConverterReport', 'evaluateStaticReceipt']);
const PREFLIGHT_PLAN_KEYS = Object.freeze(['recordType', 'schemaVersion', 'attemptId', 'executable',
  'args', 'env', 'cwd', 'stdio', 'shell', 'detached', 'expectedPgid', 'profile', 'profileSha256',
  'inputSetSha256', 'sourceAllowlistSha256', 'inventoryAuthoritySha256', 'hostBuild',
  'sandboxExecSha256', 'nodeSha256', 'adapterSha256', 'checkerSha256', 'helperSha256', 'status',
  'result', 'reason', 'staticMatch', 'executionEligible', 'runnable', 'verified']);
const PREFLIGHT_DATA_MAX_DEPTH = 64, PREFLIGHT_DATA_MAX_NODES = 10_000;

function dataDescriptors(value, keys) {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return null;
    const descriptors = Object.getOwnPropertyDescriptors(value), names = Reflect.ownKeys(descriptors);
    if (names.length !== keys.length || names.some(name => typeof name !== 'string' || !keys.includes(name))) return null;
    for (const key of keys) {
      const descriptor = descriptors[key];
      if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) return null;
    }
    return descriptors;
  } catch { return null; }
}

function safelyFrozen(value) {
  try { return Object.isFrozen(value); } catch { return false; }
}

function closedDataTree(value, requireFrozen = false) {
  const seen = new WeakSet();
  let nodes = 0;
  const visit = (item, depth) => {
    if (item === null || ['string', 'boolean'].includes(typeof item)) return true;
    if (typeof item === 'number') return Number.isFinite(item);
    if (typeof item !== 'object' || depth > PREFLIGHT_DATA_MAX_DEPTH || ++nodes > PREFLIGHT_DATA_MAX_NODES) return false;
    if (seen.has(item)) return false;
    seen.add(item);
    try {
      if (requireFrozen && !safelyFrozen(item)) return false;
      const descriptors = Object.getOwnPropertyDescriptors(item), names = Reflect.ownKeys(descriptors);
      if (names.some(name => typeof name !== 'string')) return false;
      if (Array.isArray(item)) {
        const length = descriptors.length;
        if (!length || !Object.hasOwn(length, 'value') || !Number.isSafeInteger(length.value)
          || length.value < 0 || names.length !== length.value + 1) return false;
        for (let index = 0; index < length.value; index++) {
          const descriptor = descriptors[index];
          if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')
            || !visit(descriptor.value, depth + 1)) return false;
        }
        return true;
      }
      if (![Object.prototype, null].includes(Object.getPrototypeOf(item)) || names.includes('toJSON')) return false;
      return names.every(name => {
        const descriptor = descriptors[name];
        return descriptor.enumerable && Object.hasOwn(descriptor, 'value')
          && visit(descriptor.value, depth + 1);
      });
    } catch { return false; }
  };
  return visit(value, 0);
}

function staticPreflightInput(adapters) {
  const adapterDescriptors = dataDescriptors(adapters, PREFLIGHT_ADAPTER_KEYS);
  if (!adapterDescriptors) return null;
  const context = adapterDescriptors.context.value;
  const sha256 = adapterDescriptors.sha256.value;
  const receipt = adapterDescriptors.receipt.value;
  const contextDescriptors = dataDescriptors(context, PREFLIGHT_CONTEXT_KEYS);
  const receiptDescriptors = dataDescriptors(receipt, PREFLIGHT_RECEIPT_KEYS);
  if (!safelyFrozen(adapters) || typeof sha256 !== 'function'
    || !contextDescriptors || !receiptDescriptors
    || !safelyFrozen(context) || !closedDataTree(receipt, true)
    || receiptDescriptors.recordType.value !== 'ATTEMPT_5_CONVERTER_PREFLIGHT_STATIC_RECEIPT'
    || receiptDescriptors.schemaVersion.value !== 1 || receiptDescriptors.attemptId.value !== 'attempt-5'
    || receiptDescriptors.mode.value !== 'PREPARATION_ONLY'
    || receiptDescriptors.converterPreflightAuthorized.value !== false
    || receiptDescriptors.converterGateAuthorized.value !== false
    || receiptDescriptors.executionAuthorized.value !== false) return null;
  return Object.freeze({ context, sha256 });
}

function staticPreflightResult(code, staticMatch = false) {
  return Object.freeze({
    recordType: 'ATTEMPT_5_CONVERTER_PREFLIGHT_STATIC_RESULT',
    schemaVersion: 1,
    attemptId: 'attempt-5',
    status: 'PREPARATION_ONLY',
    result: 'BLOCKED',
    code,
    reason: staticMatch ? 'STATIC_CONFINEMENT_MATCH_NOT_AUTHORIZED' : 'STATIC_CONFINEMENT_INTEGRATION_BLOCKED',
    staticMatch,
    committedPass: false,
    converterImportAllowed: false,
    executionEligible: false,
    runnable: false,
    verified: false,
    converterPreflightAuthorized: false,
    converterGateAuthorized: false,
    executionAuthorized: false,
  });
}

async function prepareStaticConfinementPreflight(adapters) {
  const input = staticPreflightInput(adapters);
  if (!input) return staticPreflightResult('PREFLIGHT_INPUT_SCHEMA_INVALID');
  let module;
  try { module = await import('./attempt5-converter-enforcement.mjs'); }
  catch { return staticPreflightResult('CONFINEMENT_MODULE_LOAD_FAILED'); }
  const moduleDescriptor = Object.getOwnPropertyDescriptor(module, 'createAttempt5ConverterEnforcement');
  if (!moduleDescriptor || !Object.hasOwn(moduleDescriptor, 'value')
    || typeof moduleDescriptor.value !== 'function') {
    return staticPreflightResult('CONFINEMENT_MODULE_SCHEMA_INVALID');
  }
  let factory;
  const sha256 = value => {
    if (typeof value !== 'string') throw Error('PREFLIGHT_SHA256_INPUT_INVALID');
    const digest = input.sha256(value);
    const expected = createHash('sha256').update(value).digest('hex');
    if (!hex(digest) || digest !== expected) throw Error('PREFLIGHT_SHA256_OUTPUT_INVALID');
    return digest;
  };
  try {
    factory = await moduleDescriptor.value(Object.freeze({ sha256 }));
  } catch { return staticPreflightResult('CONFINEMENT_FACTORY_FAILED'); }
  const factoryDescriptors = dataDescriptors(factory, PREFLIGHT_FACTORY_KEYS);
  if (!factoryDescriptors || !safelyFrozen(factory)
    || PREFLIGHT_FACTORY_KEYS.some(key => typeof factoryDescriptors[key].value !== 'function')) {
    return staticPreflightResult('CONFINEMENT_FACTORY_SCHEMA_INVALID');
  }
  let plan;
  try { plan = await factoryDescriptors.buildPlan.value(input.context); }
  catch { return staticPreflightResult('CONFINEMENT_PLAN_BUILD_FAILED'); }
  const planDescriptors = dataDescriptors(plan, PREFLIGHT_PLAN_KEYS);
  if (!planDescriptors || !closedDataTree(plan, true)
    || planDescriptors.status.value !== 'PREPARATION_ONLY'
    || planDescriptors.result.value !== 'BLOCKED' || planDescriptors.staticMatch.value !== true
    || planDescriptors.executionEligible.value !== false || planDescriptors.runnable.value !== false
    || planDescriptors.verified.value !== false) {
    return staticPreflightResult('CONFINEMENT_PLAN_SCHEMA_INVALID');
  }
  let valid;
  try { valid = await factoryDescriptors.validatePlan.value(plan, input.context); }
  catch { return staticPreflightResult('CONFINEMENT_PLAN_VALIDATION_FAILED'); }
  if (valid !== true) return staticPreflightResult('CONFINEMENT_PLAN_VALIDATION_FAILED');
  return staticPreflightResult('STATIC_CONFINEMENT_MATCH_NOT_AUTHORIZED', true);
}

export async function canonicalizeOwnedRoot(created, io) {
  if (typeof created !== 'string' || !created.startsWith('/') || created === '/') throw Error('SINK_MANIFEST_ROOT_INVALID');
  const before = await io.lstat(created), canonical = await io.realpath(created);
  const after = await io.lstat(canonical);
  if (before.symlink || after.symlink || !before.directory || !after.directory || !canonical.startsWith('/') || canonical === '/'
    || await io.realpath(canonical) !== canonical || (before.ino !== undefined && (before.ino !== after.ino || before.dev !== after.dev))) throw Error('SINK_MANIFEST_ROOT_INVALID');
  return canonical;
}

export function expectedManifestVariants(input, inventory, provenance) {
  if (!hex(provenance) || !validateInventory(input, inventory)) throw Error('SINK_MANIFEST_INPUT_INVALID');
  return VARIANTS.map(variant => {
    const source = { ...input, storageEnabled: variant.storageEnabled, admissionLimit: variant.admissionLimit }, options = buildOptions(source);
    const modules = options.workers[0].modules.map((module, index) => ({
      name: index === 0 ? 'qa-sink-entry.mjs' : index === 1 ? 'qa-private-request.mjs' : input.moduleNames[index - 2],
      bytes: index < 2 ? new TextEncoder().encode(module.contents).byteLength : inventory[index - 2].bytes,
      sha256: index < 2 ? sha(module.contents) : inventory[index - 2].sha256,
    }));
    const checks = MANIFEST_CHECKS.map(() => true);
    return { id: variant.id, input: sha({ provenance, modules, compatibilityDate: source.compatibilityDate,
      compatibilityFlags: source.compatibilityFlags, storageEnabled: source.storageEnabled, admissionLimit: source.admissionLimit }),
    manifest: sha({ modules, checks, storageEnabled: source.storageEnabled }), count: modules.length, checks };
  });
}

export function makeManifestReport(variants) {
  if (!isDataArray(variants)) throw Error('SINK_MANIFEST_GATE_RED');
  return { v: 5, attemptId: 'attempt-5', status: 'CONVERTED', workerName: 'qa-worker-sink', mainModule: 'qa-sink-entry.mjs', variants: structuredClone(variants), hash: sha(variants) };
}
export function validateManifestReport(report, expected) {
  try {
    return exact(report, ['v', 'attemptId', 'status', 'workerName', 'mainModule', 'variants', 'hash']) && report.v === 5 && report.attemptId === 'attempt-5'
      && report.workerName === 'qa-worker-sink' && report.mainModule === 'qa-sink-entry.mjs'
      && report.status === 'CONVERTED' && isDataArray(report.variants) && isDataArray(expected) && expected.length === 3
      && report.variants.length === 3 && report.hash === sha(report.variants)
      && report.variants.every((row, index) => exact(row, ['id', 'input', 'manifest', 'count', 'checks'])
        && exact(expected[index], ['id', 'input', 'manifest', 'count', 'checks']) && row.id === VARIANTS[index].id && row.id === expected[index].id
        && hex(row.input) && row.input === expected[index].input && hex(row.manifest) && row.manifest === expected[index].manifest
        && Number.isSafeInteger(row.count) && row.count >= 3 && row.count === expected[index].count
        && isDataArray(row.checks) && isDataArray(expected[index].checks) && row.checks.length === MANIFEST_CHECKS.length && row.checks.every(value => value === true)
        && JSON.stringify(row.checks) === JSON.stringify(expected[index].checks));
  } catch { return false; }
}

export function createHandshakeConsumer() {
  let consumed = false;
  return async (channel, tempRoot) => {
    if (consumed) throw Error('SINK_MANIFEST_HANDSHAKE_INVALID');
    consumed = true;
    if (!channel || channel.fd !== 3 || !['PIPE', 'SOCKET'].includes(channel.kind)) throw Error('SINK_MANIFEST_HANDSHAKE_INVALID');
    try {
      const payload = await channel.receive();
      if (!exact(payload, ['v', 'attemptId', 'tempRoot', 'nonce', 'capability']) || payload.v !== 5 || payload.attemptId !== 'attempt-5'
        || payload.tempRoot !== tempRoot || !hex(payload.nonce) || !hex(payload.capability) || payload.nonce === payload.capability) throw Error('INVALID');
      const proof = phase => sha({ phase, attemptId: payload.attemptId, tempRoot, nonce: payload.nonce, capability: payload.capability });
      await channel.send({ v: 5, attemptId: 'attempt-5', nonce: payload.nonce, proof: proof('ACK') });
      const confirm = await channel.receive();
      if (!exact(confirm, ['v', 'attemptId', 'nonce', 'proof']) || confirm.v !== 5 || confirm.attemptId !== 'attempt-5'
        || confirm.nonce !== payload.nonce || confirm.proof !== proof('CONFIRM')) throw Error('INVALID');
      return { tempRoot, attemptId: 'attempt-5' };
    } catch { throw Error('SINK_MANIFEST_HANDSHAKE_INVALID'); }
    finally { channel.close?.(); }
  };
}
export const consumeChildHandshake = createHandshakeConsumer();

async function openInheritedChannel() {
  // Descriptor-only probe precedes all product/temp access and converter imports.
  const fs = await import('node:fs');
  let stat;
  try { stat = fs.fstatSync(3); } catch { throw Error('SINK_MANIFEST_HANDSHAKE_INVALID'); }
  if (!stat.isFIFO() && !stat.isSocket()) throw Error('SINK_MANIFEST_HANDSHAKE_INVALID');
  const reader = fs.createReadStream(null, { fd: 3, autoClose: false }), writer = fs.createWriteStream(null, { fd: 3, autoClose: false });
  let buffer = '', messages = 0, ended = false;
  const queue = [], pending = [];
  const rejectAll = () => { ended = true; for (const value of pending.splice(0)) value.reject(Error('SINK_MANIFEST_HANDSHAKE_INVALID')); };
  reader.on('data', chunk => {
    buffer += chunk.toString('utf8'); if (Buffer.byteLength(buffer) > 512) { rejectAll(); return; }
    for (let offset; (offset = buffer.indexOf('\n')) >= 0;) {
      const raw = buffer.slice(0, offset); buffer = buffer.slice(offset + 1);
      if (++messages > 2) { rejectAll(); return; }
      try { const value = parseUniqueJson(raw); if (pending.length) pending.shift().resolve(value); else queue.push(value); }
      catch { rejectAll(); }
    }
  });
  reader.on('error', rejectAll); reader.on('end', rejectAll); writer.on('error', rejectAll);
  return { fd: 3, kind: stat.isFIFO() ? 'PIPE' : 'SOCKET',
    receive: () => queue.length ? Promise.resolve(queue.shift()) : ended ? Promise.reject(Error('SINK_MANIFEST_HANDSHAKE_INVALID')) : new Promise((resolve, reject) => pending.push({ resolve, reject })),
    send: value => new Promise((resolve, reject) => writer.write(JSON.stringify(value) + '\n', error => error ? reject(Error('SINK_MANIFEST_HANDSHAKE_INVALID')) : resolve())),
    close: () => { reader.destroy(); writer.destroy(); fs.close(3, () => {}); } };
}

/** Explicit future conversion child only. No constructor, Worker, D1 or listener. */
export async function convertPreparedManifest(input, inventory, verifyOwnedPaths, provenance) {
  if (await verifyOwnedPaths() !== true || !validateInventory(input, inventory)) throw Error('SINK_MANIFEST_INPUT_INVALID');
  const { convertV4MiniflareOptions } = await import('miniflare');
  const expected = expectedManifestVariants(input, inventory, provenance), variants = [];
  for (const [index, variant] of VARIANTS.entries()) {
    const source = { ...input, storageEnabled: variant.storageEnabled, admissionLimit: variant.admissionLimit };
    const actual = projectConvertedManifest(convertV4MiniflareOptions(buildOptions(source)), source, inventory);
    const checks = MANIFEST_CHECKS.map(key => actual.invariants[key]);
    variants.push({ id: variant.id, input: expected[index].input, manifest: sha({ modules: actual.modules, checks, storageEnabled: actual.storageEnabled }), count: actual.modules.length, checks });
  }
  if (await verifyOwnedPaths() !== true) throw Error('SINK_MANIFEST_INPUT_INVALID');
  const report = makeManifestReport(variants);
  if (!validateManifestReport(report, expected) || Buffer.byteLength(JSON.stringify(report)) > OUTPUT_BYTES) throw Error('SINK_MANIFEST_GATE_RED');
  return report;
}

/** Coordination is testable with in-memory callbacks; supplied flags do not attest OS isolation. */
export async function runManifestGate(context, ports) {
  if (!verified(context.isolation)) throw Error('SINK_MANIFEST_ISOLATION_UNVERIFIED');
  if (!validateManifestReport(makeManifestReport(context.expectedVariants), context.expectedVariants)) throw Error('SINK_MANIFEST_GATE_RED');
  const deadlineMs = ports.now() + GATE_MAXIMUM_MS;
  let result, failed = false, natural = false, stopped = false;
  const bounded = (start, deadline) => rpcDeadline({ start, now: ports.now, schedule: ports.schedule, cancel: ports.cancel,
    deadlineMs: deadline, abort: () => {}, onLate: () => {} });
  try {
    const outcome = await bounded(() => ports.startOwnedChild({ tempRoot: context.tempRoot, maximumBytes: OUTPUT_BYTES,
      maximumChunks: OUTPUT_CHUNKS, deadlineMs: deadlineMs - FINALIZE_RESERVE_MS }), deadlineMs - FINALIZE_RESERVE_MS);
    if (outcome.status !== 'RETURNED') throw Error('CHILD_FAILED');
    const child = outcome.value;
    natural = child.naturalStopped === true && child.quiescent === true;
    if (!natural || child.exitCode !== 0 || child.signal !== null || child.stderr !== '' || typeof child.stdout !== 'string'
      || new TextEncoder().encode(child.stdout).byteLength > OUTPUT_BYTES) throw Error('OUTPUT_INVALID');
    result = parseUniqueJson(child.stdout);
    if (!validateManifestReport(result, context.expectedVariants)) throw Error('REPORT_INVALID');
  } catch { failed = true; }
  if (!natural) {
    const stopping = await bounded(() => ports.stopOwnedChild(), deadlineMs);
    stopped = stopping.status === 'RETURNED' && stopping.value === true;
    if (!stopped) failed = true;
  }
  if (!natural && !stopped) throw Error('SINK_MANIFEST_GATE_RED');
  const cleanup = await bounded(() => ports.cleanupOwned(), deadlineMs);
  if (cleanup.status !== 'RETURNED' || cleanup.value !== true) failed = true;
  if (failed) throw Error('SINK_MANIFEST_GATE_RED');
  return result;
}

/** Legacy parent adapter is disabled; caller-supplied capabilities cannot authorize it. */
export async function createOwnedProcessAdapter() {
  throw Error('SINK_MANIFEST_ISOLATION_UNVERIFIED');
}

/** No implicit parent launch. A verified enforcement adapter is a later reviewed gate. */
export async function cliMain(args, adapters = {}) {
  if (args.length === 1 && args[0] === '--preflight-confinement') {
    return prepareStaticConfinementPreflight(adapters);
  }
  if (args.length === 2 && args[0] === '--owned-conversion-child') {
    if (process.env.NODE_OPTIONS || process.env.MINIFLARE_WORKERD_PATH || process.versions.pnp) throw Error('SINK_MANIFEST_ENV_INVALID');
    const channel = Object.hasOwn(adapters, 'channel') ? adapters.channel : await openInheritedChannel();
    await consumeChildHandshake(channel, args[1]);
    const { prepareManifestInput } = await import('../../tests/helpers/saas-worker-sink-attempt5-fixture.mjs');
    const prepared = await prepareManifestInput(args[1]);
    return convertPreparedManifest(prepared.input, prepared.inventory, prepared.verifyOwnedPaths, prepared.provenance);
  }
  throw Error('SINK_MANIFEST_ISOLATION_UNVERIFIED');
}

if (isMain(import.meta.url, process.argv[1])) {
  const directArgs = process.argv.slice(2);
  void cliMain(directArgs)
    .then(report => {
      if (directArgs.length === 1 && directArgs[0] === '--preflight-confinement') {
        process.stderr.write('SINK_ATTEMPT5_MANIFEST_GATE_BLOCKED\n'); process.exitCode = 1; return;
      }
      process.stdout.write(JSON.stringify(report) + '\n');
    })
    .catch(() => { process.stderr.write('SINK_ATTEMPT5_MANIFEST_GATE_BLOCKED\n'); process.exitCode = 1; });
}
