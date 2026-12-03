import { isAbsolute, join, normalize } from 'node:path';
import { composeModules, validateModules } from './attempt5-bootstrap-contract.mjs';
import { ENTRY_SOURCE } from './attempt5-entry-source.mjs';
import { isClosedRecord as exact, isDataArray } from './attempt5-private-request.mjs';

// Pure V4 descriptors: the future fixture and explicit converter gate share this builder.
// Paths below are only lexical checks. Realpaths/symlinks require a separately owned adapter.
const keys = ['tempRoot', 'runDirectory', 'serverDirectory', 'clientDirectory', 'compatibilityDate',
  'compatibilityFlags', 'moduleNames', 'privateRequestSource', 'token', 'handleStructuredLogs',
  'denyEgress', 'storageEnabled', 'admissionLimit'];
const pathValid = path => typeof path === 'string' && isAbsolute(path) && normalize(path) === path
  && !/[\\\0\r\n]/.test(path);
export function validateOptionsInput(input) {
  try {
    return exact(input, keys) && pathValid(input.tempRoot) && input.tempRoot !== '/'
      && pathValid(input.runDirectory) && pathValid(input.serverDirectory) && pathValid(input.clientDirectory)
      && input.runDirectory === join(input.tempRoot, 'worker-runtime')
      && input.serverDirectory === join(input.runDirectory, 'server') && input.clientDirectory === join(input.runDirectory, 'client')
      && input.compatibilityDate === '2026-10-06' && isDataArray(input.compatibilityFlags)
      && input.compatibilityFlags.length === 1 && input.compatibilityFlags[0] === 'nodejs_compat'
      && typeof input.token === 'string' && /^[a-f0-9]{64}$/.test(input.token)
      && typeof input.handleStructuredLogs === 'function' && typeof input.denyEgress === 'function'
      && typeof input.storageEnabled === 'boolean' && Number.isSafeInteger(input.admissionLimit) && input.admissionLimit > 0
      && validateModules(composeModules({ serverDirectory: input.serverDirectory, entrySource: ENTRY_SOURCE,
        privateRequestSource: input.privateRequestSource, moduleNames: input.moduleNames }), input.serverDirectory);
  } catch { return false; }
}

export function buildOptions(input) {
  if (!validateOptionsInput(input)) throw Error('ATTEMPT5_OPTIONS_INVALID');
  const categories = ['admission', 'health', 'read', 'mutation', 'restore', 'auth'];
  const ratePolicy = JSON.stringify(Object.fromEntries(categories.map(category => [category,
    { limit: category === 'admission' ? input.admissionLimit : 100, windowMs: 60_000 }])));
  return {
    rootPath: input.runDirectory, host: '127.0.0.1', port: 0, inspectorPort: 0, logRequests: false,
    telemetry: { enabled: false }, handleStructuredLogs: input.handleStructuredLogs,
    unsafeDevRegistryPath: join(input.runDirectory, 'registry'), resourcePersistencePath: join(input.runDirectory, 'state'),
    resourceTmpPath: join(input.runDirectory, 'runtime-tmp'), workers: [{
      name: 'qa-worker-sink', rootPath: input.serverDirectory, unsafeRegisterWorker: false,
      modulesRoot: input.serverDirectory, modules: composeModules({ serverDirectory: input.serverDirectory,
        entrySource: ENTRY_SOURCE, privateRequestSource: input.privateRequestSource, moduleNames: input.moduleNames }),
      compatibilityDate: input.compatibilityDate, compatibilityFlags: [...input.compatibilityFlags],
      ...(input.storageEnabled ? { d1Databases: { DB: 'qa-worker-sink-ephemeral' } } : {}),
      bindings: { QA_SINK_RPC_TOKEN: input.token, FOLEGO_SAAS_V2_READ_ENABLED: 'true',
        FOLEGO_SAAS_V2_WRITE_ENABLED: 'true', FOLEGO_SAAS_V2_SHADOW_WRITE_ENABLED: 'false', FOLEGO_SAAS_RATE_LIMITS: ratePolicy },
      assets: { directory: input.clientDirectory, binding: 'ASSETS', run_worker_first: true, routerConfig: { has_user_worker: true } },
      outboundService: input.denyEgress,
    }],
  };
}
