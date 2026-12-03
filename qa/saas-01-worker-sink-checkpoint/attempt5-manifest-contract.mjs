import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { buildOptions, validateOptionsInput } from './attempt5-options.mjs';
import { isClosedRecord as exact, isDataArray } from './attempt5-private-request.mjs';

// All converter objects are injected. This module never imports Miniflare or reads files.
const sha = text => createHash('sha256').update(text).digest('hex');
const bytes = text => new TextEncoder().encode(text).byteLength;
const guarded = check => { try { return Boolean(check()); } catch { return false; } };
const objectKeys = value => value && typeof value === 'object' ? Reflect.ownKeys(value) : [];
// The installed converter emits known optional own fields with value undefined.
// Reject extra keys/accessors even when their values are undefined.
function optional(value, required, permitted) {
  const keys = objectKeys(value);
  return keys.every(key => typeof key === 'string' && [...required, ...permitted].includes(key))
    && required.every(key => keys.includes(key)) && exact(value, keys)
    && permitted.every(key => !keys.includes(key) || value[key] === undefined);
}

/** Adapter-reported inventory is verified as data; this is not a filesystem attestation. */
export function validateInventory(input, inventory) {
  return guarded(() => validateOptionsInput(input) && isDataArray(inventory) && inventory.length === input.moduleNames.length
    && inventory.length > 0 && inventory.every((row, index) => exact(row, ['name', 'realpath', 'symlink', 'contents', 'bytes', 'sha256'])
      && row.name === input.moduleNames[index] && row.realpath === join(input.serverDirectory, row.name) && row.symlink === false
      && typeof row.contents === 'string' && Number.isSafeInteger(row.bytes) && row.bytes === bytes(row.contents)
      && typeof row.sha256 === 'string' && row.sha256 === sha(row.contents))
    && new Set(inventory.map(row => row.name)).size === inventory.length);
}

export function validateConvertedManifest(value, input, inventory) {
  return guarded(() => {
    if (!validateInventory(input, inventory)) return false;
    const options = buildOptions(input), expected = options.workers[0];
    const sharedRequired = ['host', 'port', 'inspectorPort', 'logRequests', 'telemetry', 'handleStructuredLogs',
      'unsafeDevRegistryPath', 'resourcePersistencePath', 'resourceTmpPath', 'workers'];
    const sharedOptional = ['https', 'httpsKey', 'httpsCert', 'inspectorHost', 'verbose', 'log', 'unsafeHandleRuntimeRestart',
      'handleUncaughtError', 'upstream', 'cf', 'unsafeHandleDevRegistryUpdate', 'unsafeProxySharedSecret', 'unsafeModuleFallbackService',
      'unsafeTriggerHandlers', 'unsafeRuntimeEnv', 'unsafeLocalExplorer', 'unsafeObservability', 'unsafeInspectDurableObjects',
      'isolatedResourcePersistencePath', 'stripDisablePrettyError', 'publicUrl', 'containerEngine'];
    if (!optional(value, sharedRequired, sharedOptional) || !isDataArray(value.workers) || value.workers.length !== 1
      || !exact(value.telemetry, ['enabled']) || value.telemetry.enabled !== false
      || !sharedRequired.filter(key => !['workers', 'telemetry'].includes(key)).every(key => value[key] === options[key])) return false;
    const worker = value.workers[0];
    if (!exact(worker, ['config', 'dev'])) return false;
    const config = worker.config, dev = worker.dev;
    if (!exact(config, ['name', 'compatibilityDate', 'compatibilityFlags', 'manifest', 'env', 'exports', 'assets'])
      || config.name !== expected.name || config.compatibilityDate !== expected.compatibilityDate
      || !isDataArray(config.compatibilityFlags) || JSON.stringify(config.compatibilityFlags) !== JSON.stringify(expected.compatibilityFlags)
      || !exact(config.exports, [])) return false;
    if (!optional(dev, ['rootPath', 'outboundService', 'unsafeRegisterWorker'], ['cacheAPI', 'remoteProxyConnectionString',
      'unsafeInspectorProxy', 'unsafeDirectSockets', 'unsafeOverrideFetchWorker', 'unsafeEvalBinding', 'useModuleFallbackService',
      'unsafeEphemeralDurableObjects', 'stripCfConnectingIp', 'zone', 'access']) || dev.rootPath !== input.serverDirectory
      || dev.unsafeRegisterWorker !== false || !exact(dev.outboundService, ['type', 'handler'])
      || dev.outboundService.type !== 'fetcher' || dev.outboundService.handler !== input.denyEgress) return false;
    const manifest = config.manifest;
    if (!exact(manifest, ['mainModule', 'modulesRoot', 'modules']) || manifest.mainModule !== 'qa-sink-entry.mjs'
      || manifest.modulesRoot !== input.serverDirectory) return false;
    const names = ['qa-sink-entry.mjs', 'qa-private-request.mjs', ...input.moduleNames];
    if (!exact(manifest.modules, names) || !names.every((name, index) => {
      const module = manifest.modules[name], contents = index < 2 ? expected.modules[index].contents : inventory[index - 2].contents;
      return exact(module, ['type', 'contents']) && module.type === 'esm' && module.contents === contents;
    })) return false;
    const envKeys = [...Object.keys(expected.bindings), 'ASSETS', ...(input.storageEnabled ? ['DB'] : [])];
    if (!exact(config.env, envKeys) || !Object.entries(expected.bindings).every(([key, value]) => exact(config.env[key], ['type', 'value'])
      && config.env[key].type === 'text' && config.env[key].value === value)
      || !exact(config.env.ASSETS, ['type']) || config.env.ASSETS.type !== 'assets') return false;
    if (input.storageEnabled && (!exact(config.env.DB, ['type', 'id']) || config.env.DB.type !== 'd1'
      || config.env.DB.id !== 'qa-worker-sink-ephemeral')) return false;
    return optional(config.assets, ['directory', 'hasUserWorker', 'runWorkerFirst'], ['basePath', 'htmlHandling', 'notFoundHandling'])
      && config.assets.directory === input.clientDirectory && config.assets.hasUserWorker === true && config.assets.runWorkerFirst === true;
  });
}

/** Emit hashes and fixed identity only. Tokens, callbacks, contents and paths stay local. */
export function projectConvertedManifest(value, input, inventory) {
  if (!validateConvertedManifest(value, input, inventory)) throw Error('ATTEMPT5_MANIFEST_INVALID');
  const options = buildOptions(input);
  return { v: 5, attemptId: 'attempt-5', workerName: 'qa-worker-sink', mainModule: 'qa-sink-entry.mjs',
    storageEnabled: input.storageEnabled, modules: options.workers[0].modules.map((module, index) => {
      const name = index === 0 ? 'qa-sink-entry.mjs' : index === 1 ? 'qa-private-request.mjs' : input.moduleNames[index - 2];
      const contents = index < 2 ? module.contents : inventory[index - 2].contents;
      return { name, bytes: bytes(contents), sha256: sha(contents) };
    }), invariants: { wrapperFirst: true, privateHelperPreserved: true, compiledInventoryExact: true,
      databaseLocal: true, flagsExact: true, assetsExact: true, egressHandlerExact: true, captureHandlerExact: true, pathsExact: true } };
}
